package com.kai.users.controller;

import java.time.Duration;
import java.time.Instant;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;

import com.kai.users.config.AppProperties;
import com.kai.users.dto.request.LoginRequest;
import com.kai.users.dto.request.RefreshRequest;
import com.kai.users.dto.response.TokenResponse;
import com.kai.users.dto.response.UserResponse;
import com.kai.users.exception.ApiException;
import com.kai.users.model.User;
import com.kai.users.security.LoginThrottle;
import com.kai.users.service.SessionService;
import com.kai.users.service.TokenService;
import com.kai.users.service.UserService;

/**
 * Sign-in, token refresh, sign-out. No self sign-up: ADMIN creates users via POST /api/admin/users.
 *
 * <p>Two ways to hold the refresh token:</p>
 * <ul>
 *   <li><b>Cookie mode</b> (the web UI, header {@code X-Auth-Mode: cookie}): the refresh token is set in an HttpOnly,
 *       Secure, SameSite=Strict cookie limited to the auth path, and left out of the JSON, so page scripts never see
 *       it. Refresh / logout read it from that cookie. The custom header is also the CSRF guard: another site cannot
 *       send it without a CORS preflight, which is refused.</li>
 *   <li><b>Body mode</b> (mobile / other API clients): the refresh token is in the JSON and sent back in the body.</li>
 * </ul>
 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    /** Header sent by the web UI to use the refresh token cookie. */
    public static final String MODE_HEADER = "X-Auth-Mode";
    public static final String MODE_COOKIE = "cookie";

    /** Each IP may fail more often than each email (e.g. a whole office behind 1 IP) before being blocked. */
    private static final int IP_MULTIPLIER = 5;

    private final UserService users;
    private final SessionService sessions;
    private final TokenService tokens;
    private final LoginThrottle throttle;
    private final AppProperties.AuthCookie cookie;

    public AuthController(UserService users, SessionService sessions, TokenService tokens, LoginThrottle throttle,
                          AppProperties props) {
        this.users = users;
        this.sessions = sessions;
        this.tokens = tokens;
        this.throttle = throttle;
        this.cookie = props.authCookie();
    }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest req, HttpServletResponse res) {
        String ipKey = "login-ip:" + req.getRemoteAddr();
        String emailKey = "login-email:" + UserService.normalizeEmail(body.email());
        if (throttle.blocked(emailKey, 1) || throttle.blocked(ipKey, IP_MULTIPLIER)) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many failed sign-in attempts. Try again in a few minutes.");
        }
        User u;
        try {
            u = users.authenticate(body.email(), body.password());
        } catch (ApiException e) {
            if (e.getStatus() == HttpStatus.UNAUTHORIZED) throttle.fail(ipKey, emailKey);
            throw e;
        }
        throttle.success(emailKey);
        SessionService.Issued s = sessions.start(u, req.getRemoteAddr(), req.getHeader(HttpHeaders.USER_AGENT),
                body.deviceName());
        return response(u, s, req, res);
    }

    /**
     * Exchanges a refresh token for a new access token + refresh token (the old refresh token stops working).
     * Cookie mode: the token comes from the cookie (a token in the body is also accepted once, to move a session
     * that was signed in before cookies were used). Body mode: {"refreshToken": "..."}.
     */
    @PostMapping("/refresh")
    public TokenResponse refresh(@RequestBody(required = false) RefreshRequest body, HttpServletRequest req,
                                 HttpServletResponse res) {
        String token = refreshToken(body, req);
        if (token == null) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Not signed in.");
        }
        SessionService.Issued s;
        try {
            s = sessions.refresh(token, req.getRemoteAddr());
        } catch (ApiException e) {
            // Expired / revoked: drop the dead cookie (409 = another tab just refreshed, the cookie is already newer)
            if (cookieMode(req) && e.getStatus() == HttpStatus.UNAUTHORIZED) clearCookie(res);
            throw e;
        }
        return response(s.session().getUser(), s, req, res);
    }

    /** Signs out the session tied to this refresh token. Always returns 204 (even for expired / wrong tokens). */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@RequestBody(required = false) RefreshRequest body, HttpServletRequest req,
                       HttpServletResponse res) {
        String token = refreshToken(body, req);
        if (token != null) sessions.logout(token);
        if (cookieMode(req)) clearCookie(res);
    }

    private TokenResponse response(User u, SessionService.Issued s, HttpServletRequest req, HttpServletResponse res) {
        TokenService.Issued t = tokens.issue(u, s.session());
        boolean cookieMode = cookieMode(req);
        if (cookieMode) setCookie(res, s.refreshToken(), s.session().getExpiresAt());
        return new TokenResponse(t.value(), "Bearer", t.expiresIn(), t.expiresAt(),
                cookieMode ? null : s.refreshToken(), s.session().getExpiresAt(), s.session().getId(),
                UserResponse.from(u));
    }

    /** The refresh token of this request: from the body, else (cookie mode only) from the cookie. */
    private String refreshToken(RefreshRequest body, HttpServletRequest req) {
        if (body != null && body.refreshToken() != null && !body.refreshToken().isBlank()) return body.refreshToken();
        if (!cookieMode(req) || req.getCookies() == null) return null;
        for (Cookie c : req.getCookies()) {
            if (cookie.name().equals(c.getName()) && !c.getValue().isBlank()) return c.getValue();
        }
        return null;
    }

    private static boolean cookieMode(HttpServletRequest req) {
        return MODE_COOKIE.equalsIgnoreCase(req.getHeader(MODE_HEADER));
    }

    private void setCookie(HttpServletResponse res, String value, Instant expiresAt) {
        Duration maxAge = Duration.between(Instant.now(), expiresAt);
        res.addHeader(HttpHeaders.SET_COOKIE, base(value).maxAge(maxAge.isNegative() ? Duration.ZERO : maxAge).build().toString());
    }

    private void clearCookie(HttpServletResponse res) {
        res.addHeader(HttpHeaders.SET_COOKIE, base("").maxAge(Duration.ZERO).build().toString());
    }

    private ResponseCookie.ResponseCookieBuilder base(String value) {
        return ResponseCookie.from(cookie.name(), value)
                .httpOnly(true)
                .secure(cookie.secure())
                .sameSite("Strict")
                .path(cookie.path());
    }
}
