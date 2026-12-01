package com.kai.users.dto.response;

import java.time.Instant;
import java.util.UUID;

/**
 * Returned on sign-in / refresh. accessToken: sent with every request (short-lived).
 * refreshToken: only sent to /api/auth/refresh and /api/auth/logout; every refresh issues a new one.
 * In cookie mode (web UI) it is null here: the token is in the HttpOnly cookie instead.
 */
public record TokenResponse(String accessToken, String tokenType, long expiresIn, Instant expiresAt,
                            String refreshToken, Instant refreshExpiresAt, UUID sessionId, UserResponse user) {
}
