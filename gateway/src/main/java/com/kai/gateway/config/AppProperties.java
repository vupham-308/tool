package com.kai.gateway.config;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(Auth auth, Targets targets, RateLimit rateLimit, Health health) {

    /** Verifying user-service access tokens: JWKS URL (public keys) and the expected iss claim. */
    public record Auth(String jwksUrl, String issuer) {
    }

    /** Base URL of each service (the gateway uses the host network, so 127.0.0.1:port). */
    public record Targets(String studyQuizApi, String userService, String fileTransfer, String pdfTools, String japanese) {
    }

    /**
     * "Token bucket" rate limit: each key (signed-in user, or IP) holds at most capacity requests,
     * refilled refillPerSecond per second. maxKeys: maximum number of keys kept in memory.
     */
    public record RateLimit(boolean enabled, int capacity, double refillPerSecond, int maxKeys) {
    }

    /**
     * Extra things the admin status page checks besides the targets above (they are not routed through the gateway):
     * mailService: base URL (any HTTP answer = running); postgres: host:port (TCP connect); timeout: per check.
     */
    public record Health(String mailService, String postgres, java.time.Duration timeout) {
    }
}
