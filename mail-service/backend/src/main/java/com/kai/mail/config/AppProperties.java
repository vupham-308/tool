package com.kai.mail.config;

import java.time.Duration;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Settings from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(Brevo brevo, Sender sender, String clients, Limits limits, Brand brand) {

    /** apiKey empty or dryRun = e-mails are only logged. */
    public record Brevo(String apiKey, String baseUrl, boolean dryRun) {
        public boolean live() {
            return !dryRun && apiKey != null && !apiKey.isBlank();
        }
    }

    /** Default sender + the other "from" addresses clients may use (exact address or "@domain"). */
    public record Sender(String email, String name, String allowed) {
    }

    public record Limits(int maxRecipients, int perClientPerHour, long maxAttachmentBytes, int maxSubject, int maxHtml,
                         Duration idempotencyTtl) {
    }

    /** Used by the built-in templates (layout header / footer). */
    public record Brand(String name, String url) {
    }
}
