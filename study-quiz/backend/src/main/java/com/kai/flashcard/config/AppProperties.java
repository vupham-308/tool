package com.kai.flashcard.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(Auth auth, Limits limits, Images images) {

    /**
     * Sign-in through user-service.
     * jwksUrl: the server fetches token verification keys here; issuer: expected iss claim;
     * publicUrl: the browser calls this to sign in / refresh tokens (e.g. /user-service).
     */
    public record Auth(String jwksUrl, String issuer, String publicUrl) {
    }

    /** Limits against abnormal data. */
    public record Limits(int maxSetsPerUser, int maxQuestionsPerSet, int maxOptions, int maxProgressBatch,
                         int maxRoundsPerSet, int maxSharesPerSet, int maxTestsPerSet) {
    }

    /**
     * Pictures attached to questions, stored in Cloudflare R2. Empty accountId/endpoint, bucket or keys = uploads
     * are disabled (links to https images still work).
     * publicUrl: R2 custom domain / r2.dev address serving the bucket publicly (stable, cacheable URLs); empty = the
     * server hands out short-lived presigned URLs instead.
     * maxBytes: largest accepted file; maxPerUser / maxBytesPerUser: uploaded images (count / total size) one account may keep.
     * Uploading is for verified accounts (VERIFIED_USER / ADMIN) only.
     */
    public record Images(String accountId, String endpoint, String bucket, String accessKeyId, String secretAccessKey,
                         String publicUrl, String prefix, DataSize maxBytes, int maxPerUser,
                         DataSize maxBytesPerUser) {

        public boolean enabled() {
            return (notBlank(accountId) || notBlank(endpoint)) && notBlank(bucket) && notBlank(accessKeyId)
                    && notBlank(secretAccessKey);
        }

        public String resolvedEndpoint() {
            return notBlank(endpoint) ? endpoint : "https://" + accountId + ".r2.cloudflarestorage.com";
        }

        private static boolean notBlank(String s) {
            return s != null && !s.isBlank();
        }
    }
}
