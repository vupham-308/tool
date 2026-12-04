package com.kai.flashcard.model;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

/**
 * One question of a test, in the test's order. The options are not stored (the browser shuffles them again when the
 * test is opened again): the answer is kept by id, so a new order does not change it.
 *
 * type    choice (a CHOICE question with its own options) | mc (4 answers taken from the cards) | tf (true / false) |
 *         written (typed answer)
 * answer  choice: ["o1", ...] / mc: id of the card picked / tf: true or false / written: the text; null = left blank
 * truth   tf only: whether the answer shown with the question is the real one
 */
@Entity
@IdClass(TestAnswer.Key.class)
@Table(name = "test_answers")
public class TestAnswer {

    @Id
    @Column(name = "attempt_id")
    private UUID attemptId;

    @Id
    @Column(name = "position")
    private int position;

    /** Question id (set) or subset item id (subset), like question_progress. */
    @Column(name = "question_id", nullable = false)
    private UUID questionId;

    @Column(nullable = false, length = 10)
    private String type;

    /** k2a / a2k for the cards' questions (asked by Key or by answer); null for choice. */
    @Column(length = 4)
    private String dir;

    private Boolean truth;

    @JdbcTypeCode(SqlTypes.JSON)
    private JsonNode answer;

    /** Null until the test is handed in. */
    @Column(name = "is_correct")
    private Boolean correct;

    @Column(name = "answered_at")
    private Instant answeredAt;

    protected TestAnswer() {
    }

    public TestAnswer(UUID attemptId, int position, UUID questionId, String type, String dir, Boolean truth) {
        this.attemptId = attemptId;
        this.position = position;
        this.questionId = questionId;
        this.type = type;
        this.dir = dir;
        this.truth = truth;
    }

    public UUID getAttemptId() { return attemptId; }
    public int getPosition() { return position; }
    public UUID getQuestionId() { return questionId; }
    public String getType() { return type; }
    public String getDir() { return dir; }
    public Boolean getTruth() { return truth; }
    public JsonNode getAnswer() { return answer; }
    public Boolean getCorrect() { return correct; }
    public Instant getAnsweredAt() { return answeredAt; }

    public void answer(JsonNode answer, Instant at) {
        this.answer = answer;
        this.answeredAt = at;
    }

    public void setCorrect(Boolean correct) { this.correct = correct; }

    public static class Key implements Serializable {
        private UUID attemptId;
        private int position;

        public Key() {
        }

        public Key(UUID attemptId, int position) {
            this.attemptId = attemptId;
            this.position = position;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && position == k.position && Objects.equals(attemptId, k.attemptId);
        }

        @Override
        public int hashCode() {
            return Objects.hash(attemptId, position);
        }
    }
}
