package com.kai.japanese.model;

import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

/**
 * What a user picked / typed in one exercise (course + lesson + section, e.g. choukai / 26 / 3), and whether it was
 * checked ("Kiểm tra") with which score. One row per exercise per user, replaced on every save.
 * picks: JSON object exactly as the UI keeps it ({"<item>": {"<field>": "<value>"}}), not read by the server.
 */
@Entity
@IdClass(Answer.Key.class)
@Table(name = "jp_answer")
public class Answer {

    @Id
    @Column(name = "user_id")
    private UUID userId;

    @Id
    @Column(length = 40)
    private String course;

    @Id
    @Column(length = 40)
    private String lesson;

    @Id
    private int section;

    @Column(nullable = false, columnDefinition = "text")
    private String picks;

    @Column(nullable = false)
    private boolean checked;

    /** Score of the check (null while not checked). */
    @Column(name = "score_ok")
    private Integer scoreOk;

    @Column(name = "score_all")
    private Integer scoreAll;

    /** When the user made this change (the browser's clock, never later than the server's): the newest save wins. */
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Answer() {
    }

    public Answer(UUID userId, String course, String lesson, int section) {
        this.userId = userId;
        this.course = course;
        this.lesson = lesson;
        this.section = section;
    }

    public void update(String picks, boolean checked, Integer scoreOk, Integer scoreAll, Instant updatedAt) {
        this.picks = picks;
        this.checked = checked;
        this.scoreOk = checked ? scoreOk : null;
        this.scoreAll = checked ? scoreAll : null;
        this.updatedAt = updatedAt;
    }

    public UUID getUserId() { return userId; }
    public String getCourse() { return course; }
    public String getLesson() { return lesson; }
    public int getSection() { return section; }
    public String getPicks() { return picks; }
    public boolean isChecked() { return checked; }
    public Integer getScoreOk() { return scoreOk; }
    public Integer getScoreAll() { return scoreAll; }
    public Instant getUpdatedAt() { return updatedAt; }

    /** Composite primary key (user_id, course, lesson, section). */
    public static class Key implements Serializable {
        private UUID userId;
        private String course;
        private String lesson;
        private int section;

        protected Key() {
        }

        public Key(UUID userId, String course, String lesson, int section) {
            this.userId = userId;
            this.course = course;
            this.lesson = lesson;
            this.section = section;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && section == k.section && Objects.equals(userId, k.userId)
                    && Objects.equals(course, k.course) && Objects.equals(lesson, k.lesson);
        }

        @Override
        public int hashCode() {
            return Objects.hash(userId, course, lesson, section);
        }
    }
}
