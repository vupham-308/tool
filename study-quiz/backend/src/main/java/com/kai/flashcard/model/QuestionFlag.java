package com.kai.flashcard.model;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A question flagged by a user (to come back to later). Personal like progress, but kept apart from it so resetting
 * progress does not clear the flags.
 */
@Entity
@IdClass(QuestionFlag.Key.class)
@Table(name = "question_flags", indexes = @Index(name = "ix_flags_user_set", columnList = "user_id, set_id"))
public class QuestionFlag {

    @Id
    @Column(name = "user_id")
    private UUID userId;

    @Id
    @Column(name = "question_id")
    private UUID questionId;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected QuestionFlag() {
    }

    public QuestionFlag(UUID userId, UUID questionId, UUID setId, Instant createdAt) {
        this.userId = userId;
        this.questionId = questionId;
        this.setId = setId;
        this.createdAt = createdAt;
    }

    public UUID getUserId() { return userId; }
    public UUID getQuestionId() { return questionId; }
    public UUID getSetId() { return setId; }
    public Instant getCreatedAt() { return createdAt; }

    /** Composite primary key (user_id, question_id). */
    public static class Key implements Serializable {
        private UUID userId;
        private UUID questionId;

        protected Key() {
        }

        public Key(UUID userId, UUID questionId) {
            this.userId = userId;
            this.questionId = questionId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(userId, k.userId) && Objects.equals(questionId, k.questionId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(userId, questionId);
        }
    }
}
