package com.kai.flashcard.model;

import java.util.Locale;

/**
 * What a set is for, chosen when it is created (the app shows the two kinds in separate tabs).
 * FLASHCARD: Key - Answer cards (flip, quiz with options taken from other cards, written test).
 * QUIZ: multiple-choice questions with their own options.
 * The kind does not restrict question types: it only decides where the set is listed and how it is studied.
 */
public enum SetKind {
    FLASHCARD, QUIZ;

    /** Parses the request value; blank / unknown = FLASHCARD. */
    public static SetKind of(String s) {
        if (s == null || s.isBlank()) return FLASHCARD;
        try { return valueOf(s.strip().toUpperCase(Locale.ROOT)); }
        catch (IllegalArgumentException e) { return FLASHCARD; }
    }
}
