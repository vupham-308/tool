package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetKind;

/** A set in the admin list (read-only view of any user's set). */
public record AdminSetResponse(UUID id, String name, SetKind kind, UUID ownerId, String ownerEmail, int questionCount,
                               long shareCount, Instant createdAt, Instant updatedAt) {

    public static AdminSetResponse of(QuestionSet s, long shareCount) {
        return new AdminSetResponse(s.getId(), s.getName(), s.getKind(), s.getOwnerId(), s.getOwnerEmail(), s.getQuestionCount(),
                shareCount, s.getCreatedAt(), s.getUpdatedAt());
    }
}
