package com.kai.japanese.model;

import java.io.Serializable;
import java.util.Objects;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;

/**
 * The answers of one exercise (course + lesson + section), kept only on the server: lesson.json on R2 has none, so
 * exercises are graded here (GradeService). Loaded from the SQL file made by hub/frontend/tools/choukai/prepare.py.
 * items: JSON array, one element per item of lesson.json (same order): null for an example (its answer is shown in
 * lesson.json), else {"text": [true|false per field], "answer": [per field: null | "b" | "{漢字|かな}／…" | {"any": […], "show": "…"}]}.
 */
@Entity
@IdClass(AnswerKey.Key.class)
@Table(name = "jp_key")
public class AnswerKey {

    @Id
    @Column(length = 40)
    private String course;

    @Id
    @Column(length = 40)
    private String lesson;

    @Id
    private int section;

    @Column(nullable = false, columnDefinition = "text")
    private String items;

    protected AnswerKey() {
    }

    public AnswerKey(String course, String lesson, int section, String items) {
        this.course = course;
        this.lesson = lesson;
        this.section = section;
        this.items = items;
    }

    public String getCourse() { return course; }
    public String getLesson() { return lesson; }
    public int getSection() { return section; }
    public String getItems() { return items; }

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
