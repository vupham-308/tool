package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A finished study round: created every time a user resets their progress on a set (that progress is copied to
 * progress_history before being deleted). The round in progress is not here but in question_progress.
 */
@Entity
@Table(name = "progress_rounds", indexes = @Index(name = "ix_rounds_user_set", columnList = "user_id, set_id, round_no"))
public class ProgressRound {

    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    /** The user's round number in the set (1, 2, 3...). */
    @Column(name = "round_no", nullable = false)
    private int roundNo;

    /** First answer in the round. */
    @Column(name = "started_at", nullable = false)
    private Instant startedAt;

    /** When the user pressed reset (end of the round). */
    @Column(name = "reset_at", nullable = false)
    private Instant resetAt;

    /** Number of questions in the set at reset time. */
    @Column(name = "total_questions", nullable = false)
    private int totalQuestions;

    @Column(name = "answered_count", nullable = false)
    private int answeredCount;

    @Column(name = "correct_count", nullable = false)
    private int correctCount;

    protected ProgressRound() {
    }

    public ProgressRound(UUID id, UUID userId, UUID setId, int roundNo, Instant startedAt, Instant resetAt,
                         int totalQuestions, int answeredCount, int correctCount) {
        this.id = id;
        this.userId = userId;
        this.setId = setId;
        this.roundNo = roundNo;
        this.startedAt = startedAt;
        this.resetAt = resetAt;
        this.totalQuestions = totalQuestions;
        this.answeredCount = answeredCount;
        this.correctCount = correctCount;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public UUID getSetId() { return setId; }
    public int getRoundNo() { return roundNo; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getResetAt() { return resetAt; }
    public int getTotalQuestions() { return totalQuestions; }
    public int getAnsweredCount() { return answeredCount; }
    public int getCorrectCount() { return correctCount; }
}
