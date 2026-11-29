package com.kai.filetransfer.client;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.HexFormat;
import java.util.Locale;
import java.util.Map;
import java.util.StringJoiner;
import java.util.TreeMap;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * Signs requests with AWS Signature Version 4 (S3 / Cloudflare R2). JDK only.
 * Verified against the examples in the AWS documentation (SigV4Test).
 */
public final class SigV4 {

    public static final String UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";
    private static final DateTimeFormatter AMZ_DATE =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);

    private final String accessKey;
    private final String secretKey;
    private final String region;
    private final String service;

    public SigV4(String accessKey, String secretKey, String region, String service) {
        this.accessKey = accessKey;
        this.secretKey = secretKey;
        this.region = region;
        this.service = service;
    }

    /** Result of header signing: put these headers on the request (besides host). */
    public record Signed(String amzDate, String payloadHash, String authorization) {
    }

    /**
     * Signs with the Authorization header.
     * headers: headers to sign (excluding host / x-amz-date / x-amz-content-sha256, which are added here).
     */
    public Signed sign(String method, String host, String path, Map<String, String> query,
                       Map<String, String> headers, String payloadHash, Instant now) {
        String amzDate = AMZ_DATE.format(now);
        TreeMap<String, String> h = new TreeMap<>();
        headers.forEach((k, v) -> h.put(k.toLowerCase(Locale.ROOT), v.strip()));
        h.put("host", host);
        h.put("x-amz-date", amzDate);
        h.put("x-amz-content-sha256", payloadHash);
        String signedHeaders = String.join(";", h.keySet());
        String canonical = canonicalRequest(method, path, query, h, signedHeaders, payloadHash);
        String scope = scope(amzDate);
        String signature = signature(amzDate, scope, canonical);
        String auth = "AWS4-HMAC-SHA256 Credential=" + accessKey + "/" + scope
                + ",SignedHeaders=" + signedHeaders + ",Signature=" + signature;
        return new Signed(amzDate, payloadHash, auth);
    }

    /** Presigned URL: anyone holding it can use it for expiresSeconds. Only the host header is signed. */
    public String presign(String method, String scheme, String host, String path, Map<String, String> query,
                          long expiresSeconds, Instant now) {
        String amzDate = AMZ_DATE.format(now);
        String scope = scope(amzDate);
        TreeMap<String, String> q = new TreeMap<>(query);
        q.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
        q.put("X-Amz-Credential", accessKey + "/" + scope);
        q.put("X-Amz-Date", amzDate);
        q.put("X-Amz-Expires", Long.toString(expiresSeconds));
        q.put("X-Amz-SignedHeaders", "host");
        TreeMap<String, String> h = new TreeMap<>();
        h.put("host", host);
        String canonical = canonicalRequest(method, path, q, h, "host", UNSIGNED_PAYLOAD);
        String signature = signature(amzDate, scope, canonical);
        return scheme + "://" + host + encodePath(path) + "?" + canonicalQuery(q) + "&X-Amz-Signature=" + signature;
    }

    // ---------- internals ----------

    private String scope(String amzDate) {
        return amzDate.substring(0, 8) + "/" + region + "/" + service + "/aws4_request";
    }

    private String signature(String amzDate, String scope, String canonicalRequest) {
        String stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256Hex(canonicalRequest);
        byte[] k = hmac(("AWS4" + secretKey).getBytes(StandardCharsets.UTF_8), amzDate.substring(0, 8));
        k = hmac(k, region);
        k = hmac(k, service);
        k = hmac(k, "aws4_request");
        return HexFormat.of().formatHex(hmac(k, stringToSign));
    }

    static String canonicalRequest(String method, String path, Map<String, String> query,
                                   TreeMap<String, String> headers, String signedHeaders, String payloadHash) {
        StringBuilder ch = new StringBuilder();
        headers.forEach((k, v) -> ch.append(k).append(':').append(v).append('\n'));
        return method + "\n" + encodePath(path) + "\n" + canonicalQuery(query) + "\n" + ch + "\n"
                + signedHeaders + "\n" + payloadHash;
    }

    static String canonicalQuery(Map<String, String> query) {
        TreeMap<String, String> sorted = new TreeMap<>();
        query.forEach((k, v) -> sorted.put(encode(k), encode(v == null ? "" : v)));
        StringJoiner j = new StringJoiner("&");
        sorted.forEach((k, v) -> j.add(k + "=" + v));
        return j.toString();
    }

    /** Encodes each path segment, keeping "/". */
    static String encodePath(String path) {
        StringJoiner j = new StringJoiner("/");
        for (String seg : path.split("/", -1)) j.add(encode(seg));
        return j.toString();
    }

    /** URI-encode per SigV4: only A-Z a-z 0-9 - _ . ~ are kept */
    public static String encode(String s) {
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

    public static String sha256Hex(String s) {
        return sha256Hex(s.getBytes(StandardCharsets.UTF_8));
    }

    public static String sha256Hex(byte[] b) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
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
