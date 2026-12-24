package com.kai.japanese.storage;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.StringJoiner;
import java.util.TreeMap;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Presigned GET and PUT URLs for Cloudflare R2 (S3 API, AWS Signature Version 4, query-string auth). JDK only; the same
 * algorithm as file-transfer's SigV4, reduced to presigning. Path style: https://&lt;account&gt;.r2.cloudflarestorage.com/&lt;bucket&gt;/&lt;key&gt;.
 */
public final class R2Presigner {

    private static final DateTimeFormatter AMZ_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final String REGION = "auto";
    private static final String SERVICE = "s3";

    private final String scheme;
    private final String host;
    private final String bucket;
    private final String accessKey;
    private final String secretKey;

    /** endpoint e.g. https://abc123.r2.cloudflarestorage.com */
    public R2Presigner(String endpoint, String bucket, String accessKey, String secretKey) {
        java.net.URI uri = java.net.URI.create(endpoint);
        this.scheme = uri.getScheme();
        this.host = uri.getPort() > 0 ? uri.getHost() + ":" + uri.getPort() : uri.getHost();
        this.bucket = bucket;
        this.accessKey = accessKey;
        this.secretKey = secretKey;
    }

    /** Anyone holding the URL can GET the object until signedAt + expiresSeconds. Only the host header is signed. */
    public String presignGet(String key, long expiresSeconds, Instant signedAt) {
        return presign("GET", key, expiresSeconds, signedAt);
    }

    /** Used for server-side writes of validated lesson JSON. */
    public String presignPut(String key, long expiresSeconds, Instant signedAt) {
        return presign("PUT", key, expiresSeconds, signedAt);
    }

    private String presign(String method, String key, long expiresSeconds, Instant signedAt) {
        String path = "/" + bucket + "/" + key;
        String amzDate = AMZ_DATE.format(signedAt);
        String scope = amzDate.substring(0, 8) + "/" + REGION + "/" + SERVICE + "/aws4_request";
        TreeMap<String, String> q = new TreeMap<>();
        q.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
        q.put("X-Amz-Credential", accessKey + "/" + scope);
        q.put("X-Amz-Date", amzDate);
        q.put("X-Amz-Expires", Long.toString(expiresSeconds));
        q.put("X-Amz-SignedHeaders", "host");
        String query = canonicalQuery(q);
        String canonical = method + "\n" + encodePath(path) + "\n" + query + "\nhost:" + host + "\n\nhost\nUNSIGNED-PAYLOAD";
        String toSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex(canonical);
        byte[] k = hmac(("AWS4" + secretKey).getBytes(StandardCharsets.UTF_8), amzDate.substring(0, 8));
        k = hmac(k, REGION);
        k = hmac(k, SERVICE);
        k = hmac(k, "aws4_request");
        String signature = HexFormat.of().formatHex(hmac(k, toSign));
        return scheme + "://" + host + encodePath(path) + "?" + query + "&X-Amz-Signature=" + signature;
    }

    private static String canonicalQuery(TreeMap<String, String> query) {
        TreeMap<String, String> sorted = new TreeMap<>();
        query.forEach((k, v) -> sorted.put(encode(k), encode(v)));
        StringJoiner j = new StringJoiner("&");
        sorted.forEach((k, v) -> j.add(k + "=" + v));
        return j.toString();
    }

    private static String encodePath(String path) {
        StringJoiner j = new StringJoiner("/");
        for (String seg : path.split("/", -1)) j.add(encode(seg));
        return j.toString();
    }

    /** URI-encode per SigV4: only A-Z a-z 0-9 - _ . ~ are kept. */
    static String encode(String s) {
        StringBuilder out = new StringBuilder();
        for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
            int c = b & 0xff;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '-' || c == '_' || c == '.' || c == '~') {
                out.append((char) c);
            } else {
                out.append('%').append(Character.toUpperCase(Character.forDigit(c >> 4, 16)))
                        .append(Character.toUpperCase(Character.forDigit(c & 0xf, 16)));
            }
        }
        return out.toString();
    }

    private static String sha256Hex(String s) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(s.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] hmac(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }
}
