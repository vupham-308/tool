package com.kai.flashcard.repository;

import java.util.UUID;

/** A user's correct count in one set (used by the set list: "Known x/y"). */
public record CorrectCount(UUID setId, long count) {
}
