package com.kai.users.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.kai.users.exception.ApiException;
import com.kai.users.model.User;

/**
 * Changing one's own password with a code sent by e-mail (when e-mails are on, MAIL_API_KEY set):
 * <ol>
 *   <li>{@link #start}: current password checked, new one validated, a 6-digit code is e-mailed; the pending change
 *       (code hash + BCrypt hash of the new password) is kept in Redis for 5 minutes;</li>
 *   <li>{@link #confirm}: the right code applies the new password; 5 wrong codes cancel the request.</li>
 * </ol>
 * Asking again replaces the earlier code. At most one code per minute and 5 per hour per user.
 * Without e-mail (local development) the password changes at once, as before.
 */
@Service
public class PasswordOtpService {

    private static final Logger log = LoggerFactory.getLogger(PasswordOtpService.class);

    public static final Duration CODE_TTL = Duration.ofMinutes(5);
    public static final Duration RESEND_AFTER = Duration.ofSeconds(60);
    public static final Duration HOURLY_WINDOW = Duration.ofHours(1);
    public static final int MAX_PER_HOUR = 5;
    public static final int MAX_ATTEMPTS = 5;

    /** otpRequired false = the password was changed at once (no e-mail). */
    public record Started(boolean otpRequired, String requestId, Instant expiresAt, String maskedEmail, long resendAfterSeconds) {
    }

    private final UserService users;
    private final MailNotifier mail;
    private final OtpStore store;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    @Autowired
    public PasswordOtpService(UserService users, MailNotifier mail, OtpStore store) {
        this(users, mail, store, Clock.systemUTC());
    }

    PasswordOtpService(UserService users, MailNotifier mail, OtpStore store, Clock clock) {
        this.users = users;
        this.mail = mail;
        this.store = store;
        this.clock = clock;
    }

    public Started start(UUID userId, UUID session, String currentPassword, String newPassword) {
        if (!mail.enabled()) {
            users.changeOwnPassword(userId, session, currentPassword, newPassword);
            return new Started(false, null, null, null, 0);
        }
        User u = users.checkOwnPasswordChange(userId, currentPassword, newPassword);
        try {
            if (!store.startCooldown(userId, RESEND_AFTER)) {
                long s = Math.max(1, store.cooldownLeftSeconds(userId));
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Wait " + s + " seconds before asking for a new code.");
            }
            if (store.countRequest(userId, HOURLY_WINDOW) > MAX_PER_HOUR) {
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many codes requested. Try again in an hour.");
            }
            String requestId = UUID.randomUUID().toString();
            String code = String.format("%06d", random.nextInt(1_000_000));
            store.save(userId, new OtpStore.Pending(requestId, hash(requestId, code), users.hashPassword(newPassword)), CODE_TTL);
            try {
                mail.passwordCode(u, code, (int) CODE_TTL.toMinutes());
            } catch (ApiException e) {
                store.clear(userId);        // nobody received this code
                store.endCooldown(userId);  // allow trying again at once
                throw e;
            }
            return new Started(true, requestId, clock.instant().plus(CODE_TTL), mask(u.getEmail()), RESEND_AFTER.toSeconds());
        } catch (DataAccessException e) {
            throw unavailable(e);
        }
    }

    public void confirm(UUID userId, UUID session, String requestId, String code) {
        if (requestId == null || requestId.isBlank() || code == null || !code.strip().matches("\\d{6}")) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Enter the 6-digit code from the e-mail.");
        }
        OtpStore.Confirm r;
        try {
            r = store.confirm(userId, requestId, hash(requestId, code.strip()), MAX_ATTEMPTS);
        } catch (DataAccessException e) {
            throw unavailable(e);
        }
        switch (r.status()) {
            case OK -> users.applyOwnPasswordHash(userId, session, r.newPasswordHash());
            case WRONG -> throw new ApiException(HttpStatus.BAD_REQUEST, "Wrong code. " + r.attemptsLeft() + " attempts left.");
            case LOCKED -> throw new ApiException(HttpStatus.GONE, "Too many wrong codes. Ask for a new code.");
            default -> throw new ApiException(HttpStatus.GONE, "The code has expired. Ask for a new code.");
        }
    }

    /** SHA-256 of requestId:code (the code itself is never stored). */
    static String hash(String requestId, String code) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest((requestId + ":" + code).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(h);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** a***@gmail.com */
    static String mask(String email) {
        int at = email.indexOf('@');
        if (at <= 1) return "***" + email.substring(Math.max(0, at));
        return email.charAt(0) + "***" + email.substring(at);
    }

    private static ApiException unavailable(DataAccessException e) {
        log.warn("Redis is not available for password codes: {}", e.getMessage());
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Could not create a code right now. Try again later.");
    }
}
