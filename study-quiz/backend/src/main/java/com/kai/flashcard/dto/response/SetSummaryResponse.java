package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.flashcard.model.SetRole;

/**
 * One row in the set list (own sets and sets shared with me).
 * role: OWNER | EDITOR | VIEWER; ownerEmail: the owner; correctCount: questions the caller currently gets right / knows.
 */
public record SetSummaryResponse(UUID id, String name, SetRole role, String ownerEmail, int questionCount,
                                 long correctCount, long version, Instant createdAt, Instant updatedAt) {
}
