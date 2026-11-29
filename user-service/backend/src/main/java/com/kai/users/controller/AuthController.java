package com.kai.users.controller;

import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;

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

/** Sign-in, token refresh, sign-out. No self sign-up: ADMIN creates users via POST /api/admin/users. */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    /** Each IP may fail more often than each email (e.g. a whole office behind 1 IP) before being blocked. */
    private static final int IP_MULTIPLIER = 5;

    private final UserService users;
    private final SessionService sessions;
    private final TokenService tokens;
    private final LoginThrottle throttle;

    public AuthController(UserService users, SessionService sessions, TokenService tokens, LoginThrottle throttle) {
        this.users = users;
        this.sessions = sessions;
        this.tokens = tokens;
        this.throttle = throttle;
    }

    @PostMapping("/login")
    public TokenResponse login(@Valid @RequestBody LoginRequest body, HttpServletRequest req) {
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
        return response(u, s);
    }

    /** Exchanges a refresh token for a new access token + refresh token (the old refresh token stops working). */
    @PostMapping("/refresh")
    public TokenResponse refresh(@Valid @RequestBody RefreshRequest body, HttpServletRequest req) {
        SessionService.Issued s = sessions.refresh(body.refreshToken(), req.getRemoteAddr());
        return response(s.session().getUser(), s);
    }

    /** Signs out the session tied to this refresh token. Always returns 204 (even for expired / wrong tokens). */
    @PostMapping("/logout")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void logout(@Valid @RequestBody RefreshRequest body) {
        sessions.logout(body.refreshToken());
    }

    private TokenResponse response(User u, SessionService.Issued s) {
        TokenService.Issued t = tokens.issue(u, s.session());
        return new TokenResponse(t.value(), "Bearer", t.expiresIn(), t.expiresAt(),
                s.refreshToken(), s.session().getExpiresAt(), s.session().getId(), UserResponse.from(u));
    }
}
