package com.kai.flashcard.dto.response;

import java.util.List;

/**
 * Cards split from pasted text (not saved yet): name = set name found (if any),
 * skipped = lines that could not be split, warn = warning, source = "lines" | "quizlet".
 */
public record ParseResponse(String name, List<Card> cards, List<String> skipped, String warn, String source) {

    /** One card: k = Key, a = answer. */
    public record Card(String k, String a) {
    }
}
