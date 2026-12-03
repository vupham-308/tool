package com.kai.flashcard.repository;

import java.util.UUID;

/** A user's count of questions in one set: right ones ("Known x/y") or answered ones ("Đã làm x/y"). */
public record CorrectCount(UUID setId, long count) {
}
