package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

/** A subset in its parent's list: size = questions, correct = questions the caller got right in the subset. */
public record SubsetSummaryResponse(UUID id, UUID parentId, String name, int size, long correct,
                                   Instant createdAt, Instant updatedAt) {
}
