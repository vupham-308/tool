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
        AuthCookie authCookie,
        List<String> corsOrigins,
        int maxLoginFails,
        Duration loginFailWindow,
        Mail mail) {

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

    /**
     * Refresh token cookie for the web UI (HttpOnly, SameSite=Strict, so page scripts never see the refresh token).
     * path: the PUBLIC path of /api/auth as the browser sees it (through the gateway: /user-service/api/auth), so the
     * cookie is only sent to sign-in / refresh / sign-out. secure: false only for plain-http testing on another host.
     */
    public record AuthCookie(String name, String path, boolean secure) {
    }

    /**
     * mail-service (internal, Brevo): url on the shared Docker network, apiKey = this service's key in MAIL_CLIENTS
     * (empty = no e-mails), loginUrl = link to sign in, put in the welcome e-mail.
     */
    public record Mail(String url, String apiKey, String loginUrl) {
        public boolean enabled() {
            return apiKey != null && !apiKey.isBlank() && url != null && !url.isBlank();
        }
    }
}
