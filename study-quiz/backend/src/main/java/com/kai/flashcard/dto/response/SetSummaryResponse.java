package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;

/**
 * One row in the set list (own sets and sets shared with me).
 * kind: FLASHCARD | QUIZ; role: OWNER | EDITOR | VIEWER; ownerEmail: the owner; correctCount: questions the caller currently gets right / knows;
 * answeredCount: questions the caller has answered in the current round (right or wrong).
 */
public record SetSummaryResponse(UUID id, String name, SetKind kind, SetRole role, String ownerEmail, int questionCount,
                                 long correctCount, long answeredCount, long version, Instant createdAt, Instant updatedAt) {
}
