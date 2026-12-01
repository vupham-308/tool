package com.kai.users.dto.request;

/**
 * Refresh token sent in the body (API clients). The web UI sends no body and uses the HttpOnly cookie instead,
 * so the field is optional here; a missing token is answered with 401.
 */
public record RefreshRequest(String refreshToken) {
}
