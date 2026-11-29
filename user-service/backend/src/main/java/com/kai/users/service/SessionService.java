package com.kai.users.service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.users.config.AppProperties;
import com.kai.users.exception.ApiException;
import com.kai.users.model.User;
import com.kai.users.model.UserSession;
import com.kai.users.repository.UserSessionRepository;
import com.kai.users.util.DeviceNames;

/**
 * Sign-in sessions and refresh tokens.
 *
 * <p>A refresh token looks like {@code <session id>.<256-bit secret>}; the DB only stores the SHA-256 of the secret.
 * Every refresh replaces the old token with a new one (rotation). If an old token is reused after the
 * {@code reuse-grace} window (a sign of leakage / theft), the whole session is revoked.</p>
 */
@Service
@Transactional
public class SessionService {

    private static final Logger log = LoggerFactory.getLogger(SessionService.class);
    /** Keeps revoked / expired sessions for 30 more days for lookups, then deletes them. */
    private static final Duration KEEP_HISTORY = Duration.ofDays(30);

    /** A session just created / refreshed with the raw refresh token (returned only once, never stored). */
    public record Issued(UserSession session, String refreshToken) {
    }

    private final UserSessionRepository repo;
    private final Duration idleTtl;
    private final Duration maxAge;
    private final Duration reuseGrace;
    private final int maxPerUser;
    private final SecureRandom random = new SecureRandom();
    private final Clock clock = Clock.systemUTC();

    public SessionService(UserSessionRepository repo, AppProperties props) {
        this.repo = repo;
        this.idleTtl = props.session().idleTtl();
        this.maxAge = props.session().maxAge();
        this.reuseGrace = props.session().reuseGrace();
        this.maxPerUser = props.session().maxPerUser();
    }

    /** After a successful sign-in: create a new session. Over the session limit, close the least recently used one. */
    public Issued start(User user, String ip, String userAgent, String deviceName) {
        Instant now = clock.instant();
        List<UserSession> active = repo.findActiveByUser(user.getId(), now);
        for (int i = maxPerUser - 1; i < active.size(); i++) active.get(i).revoke("limit", now);

        String secret = newSecret();
        String name = DeviceNames.clean(deviceName);
        UserSession s = new UserSession(user, hash(secret),
                name != null ? name : DeviceNames.fromUserAgent(userAgent),
                truncate(userAgent, 300), truncate(ip, 64), now, now.plus(idleTtl));
        repo.save(s);
        return new Issued(s, s.getId() + "." + secret);
    }

    /** Exchanges a refresh token for new tokens. On failure the session revoke is still recorded (no rollback). */
    @Transactional(noRollbackFor = ApiException.class)
    public Issued refresh(String refreshToken, String ip) {
        Instant now = clock.instant();
        String presented = hash(secretOf(refreshToken));
        UserSession s = find(refreshToken);

        if (s.getRevokedAt() != null) throw unauthorized("Your session has ended, please sign in again.");
        if (!s.isActive(now)) throw unauthorized("Your session has expired, please sign in again.");

        if (!same(presented, s.getRefreshHash())) {
            boolean previous = same(presented, s.getPrevRefreshHash());
            if (previous && s.getRotatedAt() != null && now.isBefore(s.getRotatedAt().plus(reuseGrace))) {
                // Two tabs refreshing at the same time: the slower one uses the just-replaced token. Not treated as an attack.
                throw new ApiException(HttpStatus.CONFLICT, "This token was just refreshed elsewhere, please use the latest token.");
            }
            s.revoke("reuse", now);
            log.warn("Refresh token reused, revoked session {} of user {}", s.getId(), s.getUser().getId());
            throw unauthorized("An old refresh token was reused, so the session has been revoked. Please sign in again.");
        }
        User u = s.getUser();
        if (!u.isEnabled()) {
            s.revoke("disabled", now);
            throw new ApiException(HttpStatus.FORBIDDEN, "This account is disabled. Contact an administrator.");
        }

        String secret = newSecret();
        Instant hardLimit = s.getCreatedAt().plus(maxAge);
        Instant next = now.plus(idleTtl);
        s.rotate(hash(secret), truncate(ip, 64), now, next.isBefore(hardLimit) ? next : hardLimit);
        return new Issued(s, s.getId() + "." + secret);
    }

    /** Sign-out with the refresh token (works even after the access token expired). Wrong tokens are ignored. */
    public void logout(String refreshToken) {
        try {
            String presented = hash(secretOf(refreshToken));
            UserSession s = find(refreshToken);
            if (same(presented, s.getRefreshHash())) s.revoke("logout", clock.instant());
        } catch (ApiException e) {
            // wrong token / session gone: treated as already signed out
        }
    }

    // ---------- lookup / revoke ----------

    @Transactional(readOnly = true)
    public List<UserSession> activeOf(UUID userId) {
        return repo.findActiveByUser(userId, clock.instant());
    }

    @Transactional(readOnly = true)
    public Page<UserSession> allActive(Pageable pageable) {
        return repo.findAllActive(clock.instant(), pageable);
    }

    /** Revokes 1 session. userId != null: the session must belong to that user (a user signing out their own device). */
    public void revoke(UUID sessionId, UUID userId, String reason) {
        UserSession s = repo.findById(sessionId)
                .filter(x -> userId == null || x.getUser().getId().equals(userId))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Session not found."));
        s.revoke(reason, clock.instant());
    }

    public int revokeAll(UUID userId, String reason) {
        return repo.revokeAll(userId, reason, clock.instant());
    }

    public int revokeAllExcept(UUID userId, UUID keep, String reason) {
        return repo.revokeAllExcept(userId, keep, reason, clock.instant());
    }

    /** Every day at 3:17 am: delete sessions revoked / expired more than 30 days ago. */
    @Scheduled(cron = "0 17 3 * * *")
    public void purgeOld() {
        int n = repo.purgeBefore(clock.instant().minus(KEEP_HISTORY));
        if (n > 0) log.info("Deleted {} old sessions", n);
    }

    // ---------- refresh token ----------

    private UserSession find(String refreshToken) {
        UUID id = idOf(refreshToken);
        return repo.findWithUser(id).orElseThrow(() -> unauthorized("Invalid refresh token."));
    }

    static UUID idOf(String token) {
        int dot = token == null ? -1 : token.indexOf('.');
        if (dot <= 0) throw unauthorized("Invalid refresh token.");
        try {
            return UUID.fromString(token.substring(0, dot));
        } catch (IllegalArgumentException e) {
            throw unauthorized("Invalid refresh token.");
        }
    }

    static String secretOf(String token) {
        idOf(token);
        int dot = token.indexOf('.');
        String secret = token.substring(dot + 1);
        if (secret.length() != 43) throw unauthorized("Invalid refresh token.");
        return secret;
    }

    private String newSecret() {
        byte[] b = new byte[32];
        random.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    static String hash(String secret) {
        try {
            byte[] h = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.US_ASCII));
            return HexFormat.of().formatHex(h);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Constant-time comparison. */
    static boolean same(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(a.getBytes(StandardCharsets.US_ASCII), b.getBytes(StandardCharsets.US_ASCII));
    }

    private static String truncate(String s, int max) {
        if (s == null) return null;
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static ApiException unauthorized(String message) {
        return new ApiException(HttpStatus.UNAUTHORIZED, message);
    }
}
