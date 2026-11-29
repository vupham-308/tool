package com.kai.users.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.users.model.UserSession;

/** A sign-in session. current = the session of this very request. userId/userEmail: ADMIN API only. */
public record SessionResponse(UUID id, UUID userId, String userEmail, String deviceName, String ip, String userAgent,
                              Instant createdAt, Instant lastUsedAt, Instant expiresAt, boolean current) {
    public static SessionResponse of(UserSession s, UUID currentId, boolean withUser) {
        return new SessionResponse(s.getId(),
                withUser ? s.getUser().getId() : null, withUser ? s.getUser().getEmail() : null,
                s.getDeviceName(), s.getIp(), s.getUserAgent(),
                s.getCreatedAt(), s.getLastUsedAt(), s.getExpiresAt(), s.getId().equals(currentId));
    }
}
