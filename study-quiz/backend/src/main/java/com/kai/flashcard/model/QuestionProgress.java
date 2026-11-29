package com.kai.flashcard.model;

import java.io.Serializable;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A user's latest answer to a question (each answer overwrites, no history kept here).
 * The table does not grow over time: at most questions x users rows.
 */
@Entity
@IdClass(QuestionProgress.Key.class)
@Table(name = "question_progress", indexes = @Index(name = "ix_progress_user_set", columnList = "user_id, set_id"))
public class QuestionProgress {

    @Id
    @Column(name = "user_id")
    private UUID userId;

    @Id
    @Column(name = "question_id")
    private UUID questionId;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    /** CHOICE: ids of the chosen options. FLASHCARD: null. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> selected;

    /** CHOICE: graded by the server. FLASHCARD: the user pressed "Known" (true) / "Not yet" (false). */
    @Column(name = "is_correct", nullable = false)
    private boolean correct;

    @Column(name = "answered_at", nullable = false)
    private Instant answeredAt;

    protected QuestionProgress() {
    }

    public QuestionProgress(UUID userId, UUID questionId, UUID setId) {
        this.userId = userId;
        this.questionId = questionId;
        this.setId = setId;
    }

    public UUID getUserId() { return userId; }
    public UUID getQuestionId() { return questionId; }
    public UUID getSetId() { return setId; }
    public List<String> getSelected() { return selected; }
    public boolean isCorrect() { return correct; }
    public Instant getAnsweredAt() { return answeredAt; }

    public void record(List<String> selected, boolean correct, Instant answeredAt) {
        this.selected = selected;
        this.correct = correct;
        this.answeredAt = answeredAt;
    }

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
