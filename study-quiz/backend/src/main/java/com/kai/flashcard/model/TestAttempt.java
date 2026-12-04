package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * One test ("Kiểm tra") of a user on a set or subset: separate from the study progress (question_progress), it never
 * changes "Đã thuộc". IN_PROGRESS while being done (saved from the browser so it can go on later / on another device),
 * SUBMITTED once handed in (then it is history). Its questions and answers: test_answers.
 */
@Entity
@Table(name = "test_attempts", indexes = @Index(name = "ix_tests_user_set", columnList = "user_id, set_id, status"))
public class TestAttempt {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    /** Set id or subset id (same as the progress tables). */
    @Column(name = "set_id", nullable = false)
    private UUID setId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private TestStatus status;

    /** The test's settings as chosen in the browser (question types, direction, shuffle...), shown again in history. */
    @JdbcTypeCode(SqlTypes.JSON)
    private JsonNode settings;

    @Column(name = "total_questions", nullable = false)
    private int totalQuestions;

    /** Questions with an answer (blank ones are not counted). */
    @Column(name = "answered_count", nullable = false)
    private int answeredCount;

    /** Set when handed in. */
    @Column(name = "correct_count", nullable = false)
    private int correctCount;

    /** Question on screen (0-based), to open the test again where it was left. */
    @Column(name = "current_index", nullable = false)
    private int currentIndex;

    /** Time actually spent (counted by the browser while the tab is shown); never goes down. */
    @Column(name = "duration_ms", nullable = false)
    private long durationMs;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    @Column(name = "submitted_at")
    private Instant submittedAt;

    protected TestAttempt() {
    }

    public TestAttempt(UUID id, UUID userId, UUID setId, JsonNode settings, int totalQuestions, Instant now) {
        this.id = id;
        this.userId = userId;
        this.setId = setId;
        this.status = TestStatus.IN_PROGRESS;
        this.settings = settings;
        this.totalQuestions = totalQuestions;
        this.startedAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getSetId() { return setId; }
    public TestStatus getStatus() { return status; }
    public JsonNode getSettings() { return settings; }
    public int getTotalQuestions() { return totalQuestions; }
    public int getAnsweredCount() { return answeredCount; }
    public int getCorrectCount() { return correctCount; }
    public int getCurrentIndex() { return currentIndex; }
    public long getDurationMs() { return durationMs; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Instant getSubmittedAt() { return submittedAt; }

    public void setAnsweredCount(int answeredCount) { this.answeredCount = answeredCount; }
    public void setCorrectCount(int correctCount) { this.correctCount = correctCount; }
    public void setCurrentIndex(int currentIndex) { this.currentIndex = currentIndex; }
    public void setDurationMs(long durationMs) { this.durationMs = durationMs; }
    public void touch(Instant now) { this.updatedAt = now; }

    public void submit(Instant now) {
        this.status = TestStatus.SUBMITTED;
        this.submittedAt = now;
        this.updatedAt = now;
    }
}
