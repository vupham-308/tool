package com.kai.japanese.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/** The last check of one exercise for one user. */
@Entity
@Table(name = "jp_attempt",
        indexes = @Index(name = "ix_attempt_user_ex", columnList = "user_id, course, lesson, section, created_at"),
        uniqueConstraints = @UniqueConstraint(name = "uq_attempt_user_ex", columnNames = {"user_id", "course", "lesson", "section"}))
public class Attempt {

    /** UUID v8: later ids sort after earlier ones. */
    @Id
    private UUID id;

    @Column(name = "user_id", nullable = false)
    private UUID userId;

    @Column(nullable = false, length = 40)
    private String course;

    @Column(nullable = false, length = 40)
    private String lesson;

    @Column(nullable = false)
    private int section;

    @Column(nullable = false, columnDefinition = "text")
    private String picks;

    @Column(name = "score_ok", nullable = false)
    private int scoreOk;

    @Column(name = "score_all", nullable = false)
    private int scoreAll;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected Attempt() {
    }

    public Attempt(UUID id, UUID userId, String course, String lesson, int section, String picks,
                   int scoreOk, int scoreAll, Instant createdAt) {
        this.id = id;
        this.userId = userId;
        this.course = course;
        this.lesson = lesson;
        this.section = section;
        this.picks = picks;
        this.scoreOk = scoreOk;
        this.scoreAll = scoreAll;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getUserId() { return userId; }
    public String getCourse() { return course; }
    public String getLesson() { return lesson; }
    public int getSection() { return section; }
    public String getPicks() { return picks; }
    public int getScoreOk() { return scoreOk; }
    public int getScoreAll() { return scoreAll; }
    public Instant getCreatedAt() { return createdAt; }
}
