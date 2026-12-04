package com.kai.flashcard.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(Auth auth, Limits limits) {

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
}
