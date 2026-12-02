package com.kai.users.service;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import com.kai.users.config.AppProperties;
import com.kai.users.exception.ApiException;
import com.kai.users.model.User;

import jakarta.annotation.PreDestroy;

/**
 * Sends e-mails through mail-service (internal API, X-Api-Key). Fire-and-forget on a background thread: a mail error is
 * logged and never breaks the account operation. The password is only put in the e-mail, never in a log.
 */
@Component
public class MailNotifier {

    private static final Logger log = LoggerFactory.getLogger(MailNotifier.class);

    /** What happened to the e-mail of one request (shown to the admin). */
    public enum Result { QUEUED, DISABLED, SKIPPED }

    private final AppProperties.Mail cfg;
    private final RestClient http;
    private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();

    public MailNotifier(AppProperties props) {
        this.cfg = props.mail();
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(5));
        f.setReadTimeout(Duration.ofSeconds(60));   // mail-service may retry Brevo a few times
        this.http = cfg != null && cfg.enabled()
                ? RestClient.builder().baseUrl(cfg.url()).defaultHeader("X-Api-Key", cfg.apiKey()).requestFactory(f).build()
                : null;
        if (http == null) log.info("MAIL_API_KEY not set: user-service sends no e-mails");
    }

    /** Whether e-mails can be sent (MAIL_API_KEY set). */
    public boolean enabled() {
        return http != null;
    }

    /**
     * Password-change code, sent right away (not in the background): the caller must know it failed, the user would
     * otherwise wait for a code that never comes. Throws 503 when mail-service does not accept it.
     */
    public void passwordCode(User u, String code, int minutes) {
        if (http == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "E-mail is not configured.");
        try {
            http.post().uri("/api/mail/send").contentType(MediaType.APPLICATION_JSON).body(Map.of(
                    "to", List.of(Map.of("email", u.getEmail(), "name", u.getDisplayName())),
                    "template", "verification-code",
                    "subject", "Mã xác minh đổi mật khẩu: " + code,
                    "params", Map.of("code", code, "expiresMinutes", minutes),
                    "tags", List.of("password-change"))).retrieve().toBodilessEntity();
        } catch (Exception e) {
            log.warn("Could not send the password-change code to user {}: {}", u.getId(), e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Could not send the code by e-mail. Try again later.");
        }
    }

    /** New account: welcome e-mail with the sign-in e-mail and the initial password in plain text. */
    public Result welcome(User u, String password) {
        if (http == null) return Result.DISABLED;
        Map<String, Object> params = new java.util.LinkedHashMap<>();
        params.put("name", u.getDisplayName());
        params.put("email", u.getEmail());
        params.put("password", password);
        if (cfg.loginUrl() != null && !cfg.loginUrl().isBlank()) params.put("loginUrl", cfg.loginUrl());
        send(Map.of(
                "to", List.of(Map.of("email", u.getEmail(), "name", u.getDisplayName())),
                "template", "welcome",
                "params", params,
                "tags", List.of("welcome"),
                "idempotencyKey", "welcome-" + u.getId()), "welcome", u);
        return Result.QUEUED;
    }

    private void send(Map<String, Object> body, String what, User u) {
        pool.submit(() -> {
            try {
                http.post().uri("/api/mail/send").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().toBodilessEntity();
                log.info("Sent {} e-mail to user {}", what, u.getId());
            } catch (Exception e) {
                log.warn("Could not send {} e-mail to user {}: {}", what, u.getId(), e.getMessage());
            }
        });
    }

    @PreDestroy
    void stop() {
        pool.shutdown();
    }
}
