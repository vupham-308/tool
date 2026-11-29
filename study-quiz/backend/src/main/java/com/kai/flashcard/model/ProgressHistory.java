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
import jakarta.persistence.Table;

/**
 * Final answer to a question in a finished round (a copy of question_progress at reset time).
 * question_id may point to a question deleted / edited later: the history stays unchanged.
 */
@Entity
@IdClass(ProgressHistory.Key.class)
@Table(name = "progress_history")
public class ProgressHistory {

    @Id
    @Column(name = "round_id")
    private UUID roundId;

    @Id
    @Column(name = "question_id")
    private UUID questionId;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> selected;

    @Column(name = "is_correct", nullable = false)
    private boolean correct;

    @Column(name = "answered_at", nullable = false)
    private Instant answeredAt;

    protected ProgressHistory() {
    }

    public ProgressHistory(UUID roundId, QuestionProgress p) {
        this.roundId = roundId;
        this.questionId = p.getQuestionId();
        this.selected = p.getSelected() == null ? null : List.copyOf(p.getSelected());
        this.correct = p.isCorrect();
        this.answeredAt = p.getAnsweredAt();
    }

    public UUID getRoundId() { return roundId; }
    public UUID getQuestionId() { return questionId; }
    public List<String> getSelected() { return selected; }
    public boolean isCorrect() { return correct; }
    public Instant getAnsweredAt() { return answeredAt; }

    /** Composite primary key (round_id, question_id). */
    public static class Key implements Serializable {
        private UUID roundId;
        private UUID questionId;

        protected Key() {
        }

        public Key(UUID roundId, UUID questionId) {
            this.roundId = roundId;
            this.questionId = questionId;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && Objects.equals(roundId, k.roundId) && Objects.equals(questionId, k.questionId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(roundId, questionId);
        }
    }
}
