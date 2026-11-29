package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.kai.flashcard.model.SetRole;

/**
 * Whole set: questions (with correct answers) + the caller's own progress, by question id.
 * role: OWNER | EDITOR | VIEWER (VIEWER cannot edit); ownerEmail: the set's owner.
 */
public record SetDetailResponse(UUID id, String name, SetRole role, String ownerEmail, long version,
                                Instant createdAt, Instant updatedAt, List<QuestionResponse> questions,
                                Map<UUID, ProgressResponse> progress) {
}
