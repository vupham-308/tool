package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A picture uploaded for a question. Questions refer to it as "img:" + id (QuestionContent.image); the bytes live in
 * R2 under storageKey. Not tied to a set: the same image can be used by copies of a set. Images no question refers
 * to are deleted by ImageCleanup a day after upload.
 */
@Entity
@Table(name = "question_images", indexes = {
        @Index(name = "ix_question_images_owner", columnList = "owner_id"),
        @Index(name = "ix_question_images_created", columnList = "created_at")
})
public class QuestionImage {

    @Id
    private UUID id;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(name = "storage_key", nullable = false, length = 300)
    private String storageKey;

    @Column(name = "content_type", nullable = false, length = 50)
    private String contentType;

    @Column(nullable = false)
    private long bytes;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    protected QuestionImage() {
    }

    public QuestionImage(UUID id, UUID ownerId, String storageKey, String contentType, long bytes, Instant createdAt) {
        this.id = id;
        this.ownerId = ownerId;
        this.storageKey = storageKey;
        this.contentType = contentType;
        this.bytes = bytes;
        this.createdAt = createdAt;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getStorageKey() { return storageKey; }
    public String getContentType() { return contentType; }
    public long getBytes() { return bytes; }
    public Instant getCreatedAt() { return createdAt; }
}
