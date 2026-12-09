package com.kai.flashcard.service;

import java.util.Locale;
import java.util.UUID;

/**
 * The API caller: id (claim "sub"), email (claim "email", lowercase; may be null) and role (claim "role":
 * ADMIN, VERIFIED_USER or USER; null when unknown).
 */
public record Caller(UUID userId, String email, String role) {

    public static Caller of(UUID userId, String email) {
        return of(userId, email, null);
    }

    public static Caller of(UUID userId, String email, String role) {
        String e = email == null || email.isBlank() ? null : email.strip().toLowerCase(Locale.ROOT);
        return new Caller(userId, e, role);
    }

    /** Verified accounts (VERIFIED_USER, ADMIN) may add pictures to questions; plain USER makes text-only sets. */
    public boolean canUseMedia() {
        return "VERIFIED_USER".equals(role) || "ADMIN".equals(role);
    }
}
