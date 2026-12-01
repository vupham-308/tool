package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;

/**
 * Whole set: questions (with correct answers) + the caller's own progress, by question id.
 * flags: ids of the questions the caller flagged (personal, kept when progress is reset).
 * kind: FLASHCARD | QUIZ; role: OWNER | EDITOR | VIEWER (VIEWER cannot edit); ownerEmail: the set's owner.
 */
public record SetDetailResponse(UUID id, String name, SetKind kind, SetRole role, String ownerEmail, long version,
                                Instant createdAt, Instant updatedAt, List<QuestionResponse> questions,
                                Map<UUID, ProgressResponse> progress, List<UUID> flags) {
}
