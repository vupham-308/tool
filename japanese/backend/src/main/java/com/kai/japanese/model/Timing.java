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
 * When each line of one exercise's script is spoken: the only place these times are kept (lesson.json on R2 has none).
 * One row per exercise (course + lesson + section), shared by every user. Loaded from the SQL file made by
 * hub/frontend/tools/choukai/prepare.py (Whisper alignment), then corrected by admins in the page's time editor.
 * lines: JSON object {"<line index>": [start, end]} in seconds, every timed line of the script.
 */
@Entity
@IdClass(Timing.Key.class)
@Table(name = "jp_timing")
public class Timing {

    @Id
    @Column(length = 40)
    private String course;

    @Id
    @Column(length = 40)
    private String lesson;

    @Id
    private int section;

    @Column(nullable = false, columnDefinition = "text")
    private String lines;

    /** The admin who saved it last (all zeros: loaded by prepare.py's SQL). */
    @Column(name = "updated_by", nullable = false)
    private UUID updatedBy;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Timing() {
    }

    public Timing(String course, String lesson, int section) {
        this.course = course;
        this.lesson = lesson;
        this.section = section;
    }

    public void update(String lines, UUID by, Instant at) {
        this.lines = lines;
        this.updatedBy = by;
        this.updatedAt = at;
    }

    public String getCourse() { return course; }
    public String getLesson() { return lesson; }
    public int getSection() { return section; }
    public String getLines() { return lines; }
    public UUID getUpdatedBy() { return updatedBy; }
    public Instant getUpdatedAt() { return updatedAt; }

    /** Composite primary key (course, lesson, section). */
    public static class Key implements Serializable {
        private String course;
        private String lesson;
        private int section;

        protected Key() {
        }

        public Key(String course, String lesson, int section) {
            this.course = course;
            this.lesson = lesson;
            this.section = section;
        }

        @Override
        public boolean equals(Object o) {
            return o instanceof Key k && section == k.section && Objects.equals(course, k.course)
                    && Objects.equals(lesson, k.lesson);
        }

        @Override
        public int hashCode() {
            return Objects.hash(course, lesson, section);
        }
    }
}
