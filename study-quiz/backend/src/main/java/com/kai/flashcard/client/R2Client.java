package com.kai.flashcard.client;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Minimal client for Cloudflare R2 (S3 API) using the JDK HttpClient + SigV4 (same as file-transfer's, cut down to
 * what question images need). Path style: https://&lt;account&gt;.r2.cloudflarestorage.com/&lt;bucket&gt;/&lt;key&gt;.
 */
public class R2Client {

    public static class R2Exception extends RuntimeException {
        public R2Exception(String message) {
            super(message);
        }
    }

    private static final Pattern ERROR_CODE = Pattern.compile("<Code>([^<]+)</Code>");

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

    /**
     * Presigned GET shown inline with the given content type. signedAt is passed in so callers can round it
     * (the same URL for a while = the browser cache keeps working).
     */
    public String presignView(String key, String contentType, Instant signedAt, Duration ttl) {
        Map<String, String> q = new LinkedHashMap<>();
        q.put("response-content-type", contentType);
        q.put("response-cache-control", "private, max-age=86400");
        return signer.presign("GET", scheme, host, path(key), q, ttl.toSeconds(), signedAt);
    }

    public void putObject(String key, String contentType, byte[] body) {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("content-type", contentType);
        check(send("PUT", key, headers, body), "uploading image");
    }

    public void delete(String key) {
        HttpResponse<String> r = send("DELETE", key, Map.of(), new byte[0]);
        if (r.statusCode() != 404) check(r, "deleting image");
    }

    private HttpResponse<String> send(String method, String key, Map<String, String> headers, byte[] body) {
        String p = path(key);
        SigV4.Signed s = signer.sign(method, host, p, Map.of(), headers, SigV4.sha256Hex(body), Instant.now());
        HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(scheme + "://" + host + SigV4.encodePath(p)))
                .timeout(Duration.ofSeconds(60))
                .header("x-amz-date", s.amzDate())
                .header("x-amz-content-sha256", s.payloadHash())
                .header("authorization", s.authorization());
        headers.forEach(b::header);
        HttpRequest req = "DELETE".equals(method)
                ? b.DELETE().build()
                : b.method(method, HttpRequest.BodyPublishers.ofByteArray(body)).build();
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
            String body = r.body() == null ? "" : r.body();
            Matcher m = ERROR_CODE.matcher(body);
            throw new R2Exception("R2 error while " + action + ": HTTP " + r.statusCode() + " " + (m.find() ? m.group(1) : ""));
        }
    }
}
