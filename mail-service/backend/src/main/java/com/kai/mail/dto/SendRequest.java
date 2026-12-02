package com.kai.mail.dto;

import java.util.List;
import java.util.Map;

/**
 * One e-mail. The content comes from exactly one of:
 * <ul>
 *   <li>{@code template}: a built-in template of this service (GET /api/mail/templates), filled with {@code params};</li>
 *   <li>{@code brevoTemplateId}: a template designed in Brevo, filled with {@code params} ({{ params.x }} in Brevo);</li>
 *   <li>{@code subject} + {@code html} (and/or {@code text}): written by the caller.</li>
 * </ul>
 * {@code subject} also overrides the subject of a template. {@code fromEmail} must be allowed (MAIL_ALLOWED_SENDERS).
 * {@code idempotencyKey}: the same key from the same client within MAIL_IDEMPOTENCY_TTL returns the first result
 * instead of sending again (safe retries).
 */
public record SendRequest(
        List<Recipient> to,
        List<Recipient> cc,
        List<Recipient> bcc,
        String subject,
        String html,
        String text,
        String template,
        Long brevoTemplateId,
        Map<String, Object> params,
        String fromEmail,
        String fromName,
        Recipient replyTo,
        List<String> tags,
        List<Attachment> attachments,
        String idempotencyKey) {
}
