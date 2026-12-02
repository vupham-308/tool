package com.kai.users.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

import com.kai.users.dto.request.ChangePasswordRequest;
import com.kai.users.dto.request.ConfirmPasswordRequest;
import com.kai.users.dto.request.UpdateMeRequest;
import com.kai.users.dto.response.SessionResponse;
import com.kai.users.dto.response.UserResponse;
import com.kai.users.service.PasswordOtpService;
import com.kai.users.service.SessionService;
import com.kai.users.service.UserService;

/** The signed-in user: own profile and signed-in devices. */
@RestController
@RequestMapping("/api/me")
public class MeController {

    private final UserService users;
    private final SessionService sessions;
    private final PasswordOtpService otp;

    public MeController(UserService users, SessionService sessions, PasswordOtpService otp) {
        this.users = users;
        this.sessions = sessions;
        this.otp = otp;
    }

    @GetMapping
    public UserResponse me(@AuthenticationPrincipal Jwt jwt) {
        return UserResponse.from(users.get(userId(jwt)));
    }

    @PatchMapping
    public UserResponse update(@AuthenticationPrincipal Jwt jwt, @Valid @RequestBody UpdateMeRequest body) {
        return UserResponse.from(users.updateProfile(userId(jwt), body.displayName()));
    }

    /**
     * Change password, step 1. With e-mails on: 202 {otpRequired: true, requestId, expiresAt, maskedEmail,
     * resendAfterSeconds}, a 6-digit code is e-mailed (valid 5 minutes); call again to get a new code.
     * Without e-mails: the password changes at once, 204 as before.
     * When it changes, other devices are signed out; this session stays but the current access token stops working,
     * the client calls /api/auth/refresh to get a new token.
     */
    @PostMapping("/password")
    public ResponseEntity<PasswordOtpService.Started> changePassword(@AuthenticationPrincipal Jwt jwt,
                                                                     @Valid @RequestBody ChangePasswordRequest body) {
        PasswordOtpService.Started r = otp.start(userId(jwt), sessionId(jwt), body.currentPassword(), body.newPassword());
        return r.otpRequired() ? ResponseEntity.accepted().body(r) : ResponseEntity.noContent().build();
    }

    /** Change password, step 2: the code from the e-mail. 204 = changed; 400 wrong code; 410 expired / too many tries. */
    @PostMapping("/password/confirm")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void confirmPassword(@AuthenticationPrincipal Jwt jwt, @RequestBody ConfirmPasswordRequest body) {
        otp.confirm(userId(jwt), sessionId(jwt), body == null ? null : body.requestId(), body == null ? null : body.code());
    }

    /** Active sessions (newest first), the current one marked. */
    @GetMapping("/sessions")
    public List<SessionResponse> sessions(@AuthenticationPrincipal Jwt jwt) {
        UUID current = sessionId(jwt);
        return sessions.activeOf(userId(jwt)).stream().map(s -> SessionResponse.of(s, current, false)).toList();
    }

    /** Signs out one of my devices (including this session). */
    @DeleteMapping("/sessions/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        sessions.revoke(id, userId(jwt), "user");
    }

    /** Signs out every other device, keeps this session. */
    @DeleteMapping("/sessions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeOthers(@AuthenticationPrincipal Jwt jwt) {
        sessions.revokeAllExcept(userId(jwt), sessionId(jwt), "user");
    }

    static UUID userId(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }

    static UUID sessionId(Jwt jwt) {
        return UUID.fromString(jwt.getClaim("sid"));
    }
}
