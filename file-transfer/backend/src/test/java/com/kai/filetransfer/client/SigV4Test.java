package com.kai.filetransfer.client;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.Map;

import org.junit.jupiter.api.Test;

/** Official examples from the AWS S3 "Signature Version 4" docs (sample key AKIAIOSFODNN7EXAMPLE). */
class SigV4Test {

    private static final SigV4 AWS = new SigV4("AKIAIOSFODNN7EXAMPLE",
            "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", "us-east-1", "s3");
    private static final Instant T = Instant.parse("2013-05-24T00:00:00Z");
    private static final String EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

    @Test
    void getObjectWithHeaders() {
        SigV4.Signed s = AWS.sign("GET", "examplebucket.s3.amazonaws.com", "/test.txt", Map.of(),
                Map.of("Range", "bytes=0-9"), EMPTY, T);
        assertEquals("AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,"
                + "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,"
                + "Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41", s.authorization());
    }

    @Test
    void putObjectWithEncodedKey() {
        Map<String, String> headers = new LinkedHashMap<>();
        headers.put("Date", "Fri, 24 May 2013 00:00:00 GMT");
        headers.put("x-amz-storage-class", "REDUCED_REDUNDANCY");
        SigV4.Signed s = AWS.sign("PUT", "examplebucket.s3.amazonaws.com", "/test$file.text", Map.of(), headers,
                SigV4.sha256Hex("Welcome to Amazon S3."), T);
        assertTrue(s.authorization().endsWith(
                "Signature=98ad721746da40c64f1a55b78f14c238d841ea1380cd77a1b5971af0ece108bd"), s.authorization());
    }

    @Test
    void getBucketLifecycleWithEmptyQueryValue() {
        SigV4.Signed s = AWS.sign("GET", "examplebucket.s3.amazonaws.com", "/", Map.of("lifecycle", ""), Map.of(), EMPTY, T);
        assertTrue(s.authorization().endsWith(
                "Signature=fea454ca298b7da1c68078a5d1bdbfbbe0d65c699e0f91ac7a200a0136783543"), s.authorization());
    }

    @Test
    void presignedGet() {
        String url = AWS.presign("GET", "https", "examplebucket.s3.amazonaws.com", "/test.txt", Map.of(), 86400, T);
        assertEquals("https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256"
                + "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request"
                + "&X-Amz-Date=20130524T000000Z&X-Amz-Expires=86400&X-Amz-SignedHeaders=host"
                + "&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404", url);
    }

    @Test
    void encodesLikeAws() {
        assertEquals("a%20b%2Fc~_-.%C3%A1", SigV4.encode("a b/c~_-.á"));
        assertEquals("/bucket/files/2026/x%20y.bin", SigV4.encodePath("/bucket/files/2026/x y.bin"));
    }
}
