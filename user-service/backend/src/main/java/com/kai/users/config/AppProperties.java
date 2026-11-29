package com.kai.users.config;

import java.time.Duration;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(
        Jwt jwt,
        Session session,
        Admin admin,
        List<String> corsOrigins,
        int maxLoginFails,
        Duration loginFailWindow) {

    /** accessTtl: access token (JWT) lifetime; keep it short because other services cannot revoke it early. */
    public record Jwt(String issuer, Duration accessTtl, String keyFile) {
    }

    /**
     * idleTtl: a session expires if not refreshed within this time; maxAge: maximum session age since sign-in;
     * reuseGrace: safety window for a just-replaced refresh token (2 tabs refreshing at once); maxPerUser: max sessions.
     */
    public record Session(Duration idleTtl, Duration maxAge, Duration reuseGrace, int maxPerUser) {
    }

    public record Admin(String email, String password, String displayName) {
    }
}
