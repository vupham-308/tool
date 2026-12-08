package com.kai.japanese.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(Auth auth, Storage storage, Limits limits) {

    /**
     * Sign-in through user-service.
     * jwksUrl: the server fetches token verification keys here; issuer: expected iss claim;
     * publicUrl: the browser calls this to sign in / refresh tokens (e.g. /user-service).
     */
    public record Auth(String jwksUrl, String issuer, String publicUrl) {
    }

    /** Cloudflare R2 holding the lesson media (library/japanese/...). Empty keys = disabled. */
    public record Storage(String accountId, String endpoint, String bucket, String accessKeyId, String secretAccessKey) {

        public boolean enabled() {
            return notBlank(bucket) && notBlank(accessKeyId) && notBlank(secretAccessKey)
                    && (notBlank(endpoint) || notBlank(accountId));
        }

        public String endpointUrl() {
            return notBlank(endpoint) ? endpoint.strip() : "https://" + accountId.strip() + ".r2.cloudflarestorage.com";
        }

        private static boolean notBlank(String s) {
            return s != null && !s.isBlank();
        }
    }

    /** Limits against abnormal data. */
    public record Limits(int maxSignPaths, int maxPicksChars, int maxAttemptsPerSection) {
    }
}
