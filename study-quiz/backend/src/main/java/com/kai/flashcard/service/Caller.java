package com.kai.flashcard.service;

import java.util.Locale;
import java.util.UUID;

/** The API caller: id (claim "sub") and email (claim "email", lowercase; may be null). */
public record Caller(UUID userId, String email) {

    public static Caller of(UUID userId, String email) {
        String e = email == null || email.isBlank() ? null : email.strip().toLowerCase(Locale.ROOT);
        return new Caller(userId, e);
    }
}
