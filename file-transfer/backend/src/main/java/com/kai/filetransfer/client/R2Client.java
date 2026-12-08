package com.kai.filetransfer.client;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Minimal client for Cloudflare R2 (S3 API) using the JDK HttpClient + SigV4.
 * Path style: https://&lt;account&gt;.r2.cloudflarestorage.com/&lt;bucket&gt;/&lt;key&gt;.
 *
 * <p>The browser uploads straight to R2 with presigned URLs; files never pass through the VPS.
 * The bucket needs CORS allowing PUT/GET from the app's domain and exposing the ETag header (see README).</p>
 */
public class R2Client {

    /** An uploaded part: part number + ETag returned by R2. */
    public record Part(int partNumber, String etag) {
    }

    public static class R2Exception extends RuntimeException {
        public R2Exception(String message) {
            super(message);
        }
    }

    private static final Pattern UPLOAD_ID = Pattern.compile("<UploadId>([^<]+)</UploadId>");
    private static final Pattern ERROR_CODE = Pattern.compile("<Code>([^<]+)</Code>");
    private static final Pattern SIZE = Pattern.compile("<Size>([0-9]+)</Size>");
    private static final Pattern NEXT_TOKEN = Pattern.compile("<NextContinuationToken>([^<]+)</NextContinuationToken>");
    private static final Pattern UPLOAD = Pattern.compile("<Upload>");

    /**
     * What the bucket really holds: objects, total bytes, unfinished multipart uploads (their parts take space too).
     * truncated: stopped after the page limit, the numbers are a lower bound.
     */
    public record Usage(long objects, long bytes, int pendingUploads, boolean truncated) {
    }

    private final SigV4 signer;
    private final String scheme;
    private final String host;
    private final String bucket;
    private final HttpClient http;

    /** endpoint e.g. https://abc123.r2.cloudflarestorage.com */
    public R2Client(String endpoint, String bucket, String accessKey, String secretKey) {
        URI uri = URI.create(endpoint);
        this.scheme = uri.getScheme();
        this.host = uri.getPort() > 0 ? uri.getHost() + ":" + uri.getPort() : uri.getHost();
        this.bucket = bucket;
        this.signer = new SigV4(accessKey, secretKey, "auto", "s3");
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
    }

    private String path(String key) {
        return "/" + bucket + "/" + key;
    }

    // ---------- presigned URLs for the browser ----------

    public String presignUploadPart(String key, String uploadId, int partNumber, Duration ttl) {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("partNumber", Integer.toString(partNumber));
        q.put("uploadId", uploadId);
        return signer.presign("PUT", scheme, host, path(key), q, ttl.toSeconds(), Instant.now());
    }

    /** Download with the original file name (Content-Disposition); the browser writes straight to disk. */
    public String presignDownload(String key, String fileName, Duration ttl) {
        String ascii = fileName.replaceAll("[^\\x20-\\x7e]", "_").replace("\"", "'").replace("\\", "_");
        String disposition = "attachment; filename=\"" + ascii + "\"; filename*=UTF-8''" + SigV4.encode(fileName);
        return signer.presign("GET", scheme, host, path(key), Map.of("response-content-disposition", disposition),
                ttl.toSeconds(), Instant.now());
    }

    /**
     * Presigned GET that the browser shows instead of saving (previews): "inline" + the file's content type.
     * Only for previewable types (see FileService.viewUrl); served from R2's own domain, never from the app's.
     */
    public String presignView(String key, String fileName, String contentType, Duration ttl) {
        String ascii = fileName.replaceAll("[^\\x20-\\x7e]", "_").replace("\"", "'").replace("\\", "_");
        String disposition = "inline; filename=\"" + ascii + "\"; filename*=UTF-8''" + SigV4.encode(fileName);
        return signer.presign("GET", scheme, host, path(key),
                Map.of("response-content-disposition", disposition, "response-content-type", contentType),
                ttl.toSeconds(), Instant.now());
    }

    /** Plain presigned GET signed at a given time (callers round it so the URL, and the browser cache, stay the same for a while). */
    public String presignGet(String key, Duration ttl, Instant signedAt) {
        return signer.presign("GET", scheme, host, path(key), Map.of(), ttl.toSeconds(), signedAt);
    }

    // ---------- server-side calls ----------

    public String createMultipartUpload(String key, String contentType) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", contentType == null || contentType.isBlank() ? "application/octet-stream" : contentType);
        HttpResponse<String> r = send("POST", key, Map.of("uploads", ""), headers, new byte[0]);
        check(r, "creating upload");
        Matcher m = UPLOAD_ID.matcher(r.body());
        if (!m.find()) throw new R2Exception("R2 did not return an UploadId");
        return m.group(1);
    }

    public void completeMultipartUpload(String key, String uploadId, List<Part> parts) {
        StringBuilder xml = new StringBuilder("<CompleteMultipartUpload>");
        for (Part p : parts) {
            String etag = p.etag().startsWith("\"") ? p.etag() : "\"" + p.etag() + "\"";
            xml.append("<Part><PartNumber>").append(p.partNumber()).append("</PartNumber><ETag>")
                    .append(escapeXml(etag)).append("</ETag></Part>");
        }
        xml.append("</CompleteMultipartUpload>");
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", "application/xml");
        HttpResponse<String> r = send("POST", key, Map.of("uploadId", uploadId), headers,
                xml.toString().getBytes(StandardCharsets.UTF_8));
        check(r, "completing upload");
        // S3 may return 200 with an <Error> in the body
        if (r.body() != null && r.body().contains("<Error>")) throw new R2Exception("R2 returned an error while completing: " + code(r.body()));
    }

    /** Uploads a whole (small) object from the server (results of background jobs). */
    public void putObject(String key, String contentType, byte[] body) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", contentType == null || contentType.isBlank() ? "application/octet-stream" : contentType);
        check(send("PUT", key, Map.of(), headers, body), "uploading file");
    }

    /** Uploads one part of a multipart upload from the server. Returns the part's ETag. */
    public String uploadPart(String key, String uploadId, int partNumber, byte[] body) {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("partNumber", Integer.toString(partNumber));
        q.put("uploadId", uploadId);
        HttpResponse<String> r = send("PUT", key, q, Map.of(), body);
        check(r, "uploading part " + partNumber);
        return r.headers().firstValue("etag").orElseThrow(() -> new R2Exception("R2 did not return an ETag"));
    }

    public void abortMultipartUpload(String key, String uploadId) {
        HttpResponse<String> r = send("DELETE", key, Map.of("uploadId", uploadId), Map.of(), new byte[0]);
        if (r.statusCode() != 404) check(r, "aborting upload");
    }

    /** Object size, empty if it does not exist. */
    public OptionalLong size(String key) {
        HttpResponse<String> r = send("HEAD", key, Map.of(), Map.of(), new byte[0]);
        if (r.statusCode() == 404) return OptionalLong.empty();
        check(r, "reading file info");
        return r.headers().firstValueAsLong("content-length");
    }

    public void delete(String key) {
        HttpResponse<String> r = send("DELETE", key, Map.of(), Map.of(), new byte[0]);
        if (r.statusCode() != 404) check(r, "deleting file");
    }

    /**
     * Adds up every object of the bucket (ListObjectsV2, 1000 per page, at most maxPages pages) and counts unfinished
     * multipart uploads. Each page is one billed "Class A" operation: callers should cache the result.
     */
    public Usage usage(int maxPages) {
        long objects = 0;
        long bytes = 0;
        String token = null;
        int pages = 0;
        do {
            Map<String, String> q = new LinkedHashMap<>();
            q.put("list-type", "2");
            q.put("max-keys", "1000");
            if (token != null) q.put("continuation-token", token);
            HttpResponse<String> r = sendPath("GET", "/" + bucket, q, Map.of(), new byte[0]);
            check(r, "listing files");
            Matcher m = SIZE.matcher(r.body());
            while (m.find()) {
                objects++;
                bytes += Long.parseLong(m.group(1));
            }
            Matcher next = NEXT_TOKEN.matcher(r.body());
            token = r.body().contains("<IsTruncated>true</IsTruncated>") && next.find() ? xmlText(next.group(1)) : null;
            pages++;
        } while (token != null && pages < maxPages);

        HttpResponse<String> u = sendPath("GET", "/" + bucket, Map.of("uploads", ""), Map.of(), new byte[0]);
        check(u, "listing unfinished uploads");
        int pending = 0;
        Matcher m = UPLOAD.matcher(u.body());
        while (m.find()) pending++;
        return new Usage(objects, bytes, pending, token != null);
    }

    // ---------- internals ----------

    private HttpResponse<String> send(String method, String key, Map<String, String> query,
                                      Map<String, String> headers, byte[] body) {
        return sendPath(method, path(key), query, headers, body);
    }

    private HttpResponse<String> sendPath(String method, String p, Map<String, String> query,
                                          Map<String, String> headers, byte[] body) {
        SigV4.Signed s = signer.sign(method, host, p, query, headers, SigV4.sha256Hex(body), Instant.now());
        String q = query.isEmpty() ? "" : "?" + SigV4.canonicalQuery(query);
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(scheme + "://" + host + SigV4.encodePath(p) + q))
                .timeout(Duration.ofSeconds(60))
                .header("x-amz-date", s.amzDate())
                .header("x-amz-content-sha256", s.payloadHash())
                .header("authorization", s.authorization());
        headers.forEach(b::header);
        HttpRequest req = switch (method) {
            case "HEAD" -> b.method("HEAD", HttpRequest.BodyPublishers.noBody()).build();
            case "DELETE" -> b.DELETE().build();
            default -> b.method(method, HttpRequest.BodyPublishers.ofByteArray(body)).build();
        };
        try {
            return http.send(req, HttpResponse.BodyHandlers.ofString());
        } catch (IOException e) {
            throw new R2Exception("Could not connect to R2: " + e.getMessage());
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new R2Exception("Interrupted while calling R2");
        }
    }

    private static void check(HttpResponse<String> r, String action) {
        if (r.statusCode() / 100 != 2) {
            throw new R2Exception("R2 error while " + action + ": HTTP " + r.statusCode() + " " + code(r.body()));
        }
    }

    private static String code(String body) {
        if (body == null) return "";
        Matcher m = ERROR_CODE.matcher(body);
        return m.find() ? m.group(1) : "";
    }

    private static String xmlText(String s) {
        return s.replace("&quot;", "\"").replace("&apos;", "'").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&");
    }

    private static String escapeXml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;");
    }
}
