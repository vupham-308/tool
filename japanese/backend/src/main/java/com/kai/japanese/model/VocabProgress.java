package com.kai.japanese.model;

import java.time.Instant;
import java.util.UUID;

import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import com.fasterxml.jackson.databind.JsonNode;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

@Entity
@Table(name = "jp_vocab_progress")
@IdClass(VocabProgress.Key.class)
public class VocabProgress {
    public record Key(UUID userId, int lessonId) implements java.io.Serializable {}

    @Id
    @Column(name = "user_id")
    private UUID userId;
    @Id
    @Column(name = "lesson_id")
    private int lessonId;
    @Version
    @Column(nullable = false)
    private long revision;
    @Column(name = "schema_version", nullable = false)
    private int schemaVersion;
    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private JsonNode state;
    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected VocabProgress() {}

    public VocabProgress(Key key) {
        this.userId = key.userId();
        this.lessonId = key.lessonId();
    }

    public void update(int schemaVersion, JsonNode state) {
        this.schemaVersion = schemaVersion;
        this.state = state;
        this.updatedAt = Instant.now();
    }

    // Revision 0 on the wire means the row does not exist.
    public long revision() { return revision + 1; }
    public int schemaVersion() { return schemaVersion; }
    public JsonNode state() { return state; }
    public Instant updatedAt() { return updatedAt; }
}
