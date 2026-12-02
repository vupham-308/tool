package com.kai.mail.service;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.kai.mail.config.AppProperties;
import com.kai.mail.dto.Attachment;
import com.kai.mail.dto.Recipient;
import com.kai.mail.dto.SendRequest;
import com.kai.mail.dto.SendResponse;
import com.kai.mail.exception.ApiException;

/**
 * Checks and sends one e-mail for a client service: content (built-in template, Brevo template or own HTML), sender
 * rules, limits (recipients, size, e-mails per client per hour), idempotency, then Brevo (or the log in dry run).
 * Stateless apart from in-memory counters: a restart resets the hourly counts and the idempotency memory.
 */
@Service
public class MailService {

    private static final Logger log = LoggerFactory.getLogger(MailService.class);
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s<>\"]{1,64}@[^@\\s<>\"]{1,190}\\.[^@\\s<>\"]{2,}$");
    private static final Pattern TAG = Pattern.compile("[A-Za-z0-9_.:-]{1,50}");
    private static final int MAX_IDEMPOTENCY_ENTRIES = 20_000;

    private final AppProperties props;
    private final TemplateService templates;
    private final BrevoClient brevo;
    private final Clock clock;

    /** client -> send times within the last hour (one entry per recipient). */
    private final Map<String, Deque<Instant>> sent = new ConcurrentHashMap<>();
    /** client + idempotencyKey -> first result. */
    private final Map<String, Remembered> remembered = new ConcurrentHashMap<>();

    private record Remembered(SendResponse response, Instant until) {
    }

    @Autowired
    public MailService(AppProperties props, TemplateService templates, BrevoClient brevo) {
        this(props, templates, brevo, Clock.systemUTC());
    }

    MailService(AppProperties props, TemplateService templates, BrevoClient brevo, Clock clock) {
        this.props = props;
        this.templates = templates;
        this.brevo = brevo;
        this.clock = clock;
        if (!props.brevo().live()) log.warn("Mail DRY RUN: e-mails are only logged (set BREVO_API_KEY to send)");
    }

    public SendResponse send(String client, SendRequest r) {
        if (r == null) throw bad("The request body is empty.");
        Instant now = clock.instant();

        // ---- idempotency: same key again = same answer, no second e-mail ----
        String idemKey = null;
        if (r.idempotencyKey() != null && !r.idempotencyKey().isBlank()) {
            if (r.idempotencyKey().length() > 200) throw bad("idempotencyKey is at most 200 characters.");
            idemKey = client + "\u0000" + r.idempotencyKey();
            Remembered old = remembered.get(idemKey);
            if (old != null && old.until().isAfter(now)) return old.response();
        }

        AppProperties.Limits lim = props.limits();
        List<Recipient> to = recipients(r.to(), "to");
        List<Recipient> cc = recipients(r.cc(), "cc");
        List<Recipient> bcc = recipients(r.bcc(), "bcc");
        if (to.isEmpty()) throw bad("At least one recipient in \"to\" is required.");
        int count = to.size() + cc.size() + bcc.size();
        if (count > lim.maxRecipients()) throw bad("At most " + lim.maxRecipients() + " recipients per e-mail.");

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("sender", sender(r));
        payload.put("to", brevoList(to));
        if (!cc.isEmpty()) payload.put("cc", brevoList(cc));
        if (!bcc.isEmpty()) payload.put("bcc", brevoList(bcc));
        if (r.replyTo() != null) payload.put("replyTo", brevoRecipient(check(r.replyTo(), "replyTo")));
        String subject = content(r, payload);
        payload.put("tags", tags(client, r.tags()));
        if (r.attachments() != null && !r.attachments().isEmpty()) payload.put("attachment", attachments(r.attachments()));
        payload.put("headers", Map.of("X-Mail-Client", client));

        // ---- rate limit per client (every recipient counts) ----
        reserve(client, count, now);

        String id = UUID.randomUUID().toString();
        SendResponse res;
        if (props.brevo().live()) {
            String messageId;
            try {
                messageId = brevo.send(payload);
            } catch (RuntimeException e) {
                release(client, count, now);   // nothing was sent: give the quota back
                throw e;
            }
            res = new SendResponse(id, "SENT", messageId, count);
            log.info("Mail {} sent for {}: {} recipient(s), subject \"{}\", brevo {}", id, client, count, subject, messageId);
        } else {
            res = new SendResponse(id, "DRY_RUN", null, count);
            log.info("Mail {} DRY RUN for {}: to {}, subject \"{}\"", id, client, to.stream().map(Recipient::email).toList(), subject);
        }
        if (idemKey != null) remember(idemKey, res, now);
        return res;
    }

    // ---------- content ----------

    /** Fills subject + htmlContent / textContent or templateId + params. Returns the subject for the log. */
    private String content(SendRequest r, Map<String, Object> payload) {
        AppProperties.Limits lim = props.limits();
        int sources = (r.template() != null && !r.template().isBlank() ? 1 : 0) + (r.brevoTemplateId() != null ? 1 : 0)
                + ((r.html() != null && !r.html().isBlank()) || (r.text() != null && !r.text().isBlank()) ? 1 : 0);
        if (sources != 1) throw bad("Give exactly one content: \"template\", \"brevoTemplateId\", or \"html\"/\"text\".");
        String subject = r.subject() == null ? null : r.subject().strip();
        if (subject != null && subject.length() > lim.maxSubject()) throw bad("subject is at most " + lim.maxSubject() + " characters.");

        if (r.template() != null && !r.template().isBlank()) {
            TemplateService.Rendered t = templates.render(r.template().strip(), r.params());
            String s = subject == null || subject.isEmpty() ? t.subject() : subject;
            payload.put("subject", s);
            payload.put("htmlContent", t.html());
            payload.put("textContent", t.text());
            return s;
        }
        if (r.brevoTemplateId() != null) {
            if (r.brevoTemplateId() <= 0) throw bad("brevoTemplateId must be positive.");
            payload.put("templateId", r.brevoTemplateId());
            if (r.params() != null && !r.params().isEmpty()) payload.put("params", r.params());
            if (subject != null && !subject.isEmpty()) payload.put("subject", subject);
            return subject == null ? "(Brevo template " + r.brevoTemplateId() + ")" : subject;
        }
        if (subject == null || subject.isEmpty()) throw bad("subject is required with html / text.");
        payload.put("subject", subject);
        if (r.html() != null && !r.html().isBlank()) {
            if (r.html().length() > lim.maxHtml()) throw bad("html is at most " + lim.maxHtml() + " characters.");
            payload.put("htmlContent", r.html());
            payload.put("textContent", r.text() != null && !r.text().isBlank() ? r.text() : TemplateService.toText(r.html()));
        } else {
            if (r.text().length() > lim.maxHtml()) throw bad("text is at most " + lim.maxHtml() + " characters.");
            payload.put("textContent", r.text());
        }
        return subject;
    }

    // ---------- sender / recipients ----------

    private Map<String, Object> sender(SendRequest r) {
        AppProperties.Sender s = props.sender();
        String email = r.fromEmail() == null || r.fromEmail().isBlank() ? s.email() : r.fromEmail().strip().toLowerCase(Locale.ROOT);
        if (!email.equalsIgnoreCase(s.email()) && !allowedSender(email)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "fromEmail " + email + " is not allowed (MAIL_ALLOWED_SENDERS).");
        }
        String name = r.fromName() == null || r.fromName().isBlank() ? s.name() : r.fromName().strip();
        if (name.length() > 100) throw bad("fromName is at most 100 characters.");
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("email", email);
        out.put("name", name);
        return out;
    }

    private boolean allowedSender(String email) {
        String allowed = props.sender().allowed();
        if (allowed == null || allowed.isBlank()) return false;
        for (String a : allowed.split(",")) {
            String x = a.strip().toLowerCase(Locale.ROOT);
            if (x.isEmpty()) continue;
            if (x.startsWith("@") ? email.endsWith(x) : email.equals(x)) return true;
        }
        return false;
    }

    private List<Recipient> recipients(List<Recipient> list, String field) {
        if (list == null) return List.of();
        List<Recipient> out = new ArrayList<>(list.size());
        for (Recipient x : list) out.add(check(x, field));
        return out;
    }

    private static Recipient check(Recipient x, String field) {
        if (x == null || x.email() == null || !EMAIL.matcher(x.email().strip()).matches()) {
            throw bad("Invalid e-mail address in \"" + field + "\".");
        }
        String name = x.name() == null ? null : x.name().strip();
        if (name != null && name.length() > 100) throw bad("Recipient names are at most 100 characters.");
        return new Recipient(x.email().strip(), name == null || name.isEmpty() ? null : name);
    }

    private static List<Map<String, Object>> brevoList(List<Recipient> list) {
        return list.stream().map(MailService::brevoRecipient).toList();
    }

    private static Map<String, Object> brevoRecipient(Recipient x) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("email", x.email());
        if (x.name() != null) m.put("name", x.name());
        return m;
    }

    // ---------- tags / attachments ----------

    /** The client name is always a tag (filter by service in Brevo's logs), plus up to 5 of the caller's tags. */
    private static List<String> tags(String client, List<String> extra) {
        List<String> out = new ArrayList<>();
        out.add(client);
        if (extra != null) {
            if (extra.size() > 5) throw bad("At most 5 tags.");
            for (String t : extra) {
                if (t == null || !TAG.matcher(t).matches()) throw bad("Tags: 1-50 characters of A-Z a-z 0-9 _ . : -");
                if (!out.contains(t)) out.add(t);
            }
        }
        return out;
    }

    private List<Map<String, Object>> attachments(List<Attachment> list) {
        if (list.size() > 10) throw bad("At most 10 attachments.");
        long total = 0;
        List<Map<String, Object>> out = new ArrayList<>();
        for (Attachment a : list) {
            if (a == null || a.name() == null || !a.name().matches("[^/\\\\:*?\"<>|\\x00-\\x1f]{1,150}\\.[A-Za-z0-9]{1,10}")) {
                throw bad("Each attachment needs a file name with an extension.");
            }
            byte[] data;
            try {
                data = Base64.getDecoder().decode(a.content() == null ? "" : a.content().replaceAll("\\s", ""));
            } catch (IllegalArgumentException e) {
                throw bad("Attachment \"" + a.name() + "\": content must be base64.");
            }
            if (data.length == 0) throw bad("Attachment \"" + a.name() + "\" is empty.");
            total += data.length;
            out.add(Map.of("name", a.name(), "content", Base64.getEncoder().encodeToString(data)));
        }
        if (total > props.limits().maxAttachmentBytes()) {
            throw bad("Attachments are at most " + props.limits().maxAttachmentBytes() / (1024 * 1024) + " MB in total.");
        }
        return out;
    }

    // ---------- limits ----------

    private void reserve(String client, int count, Instant now) {
        int max = props.limits().perClientPerHour();
        Deque<Instant> times = sent.computeIfAbsent(client, k -> new ArrayDeque<>());
        synchronized (times) {
            Instant from = now.minusSeconds(3600);
            while (!times.isEmpty() && times.peekFirst().isBefore(from)) times.pollFirst();
            if (times.size() + count > max) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS,
                        "Client " + client + " can send at most " + max + " e-mails per hour. Try again later.");
            }
            for (int i = 0; i < count; i++) times.addLast(now);
        }
    }

    private void release(String client, int count, Instant at) {
        Deque<Instant> times = sent.get(client);
        if (times == null) return;
        synchronized (times) {
            for (int i = 0; i < count && times.removeLastOccurrence(at); i++) { /* removed one */ }
        }
    }

    private void remember(String key, SendResponse res, Instant now) {
        if (remembered.size() >= MAX_IDEMPOTENCY_ENTRIES) remembered.entrySet().removeIf(e -> !e.getValue().until().isAfter(now));
        if (remembered.size() < MAX_IDEMPOTENCY_ENTRIES) remembered.put(key, new Remembered(res, now.plus(props.limits().idempotencyTtl())));
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
