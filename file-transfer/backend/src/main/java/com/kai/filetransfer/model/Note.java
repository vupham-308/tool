package com.kai.filetransfer.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A text note in "My file": seen by every device signed in to the same account, deleted when it expires.
 * Stored in the database (not R2), so any signed-in account may use it.
 */
@Entity
@Table(name = "notes", indexes = {
        @Index(name = "ix_notes_owner", columnList = "owner_id, created_at"),
        @Index(name = "ix_notes_expires", columnList = "expires_at"),
})
public class Note {

    @Id
    private UUID id;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(nullable = false, columnDefinition = "TEXT")
    private String text;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "retention_minutes", nullable = false)
    private long retentionMinutes;

    protected Note() {
    }

    public Note(UUID id, UUID ownerId, String text, Instant now, long retentionMinutes) {
        this.id = id;
        this.ownerId = ownerId;
        this.text = text;
        this.createdAt = now;
        keep(retentionMinutes, now);
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getText() { return text; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public long getRetentionMinutes() { return retentionMinutes; }

    /** Keep for retentionMinutes from now. */
    public void keep(long retentionMinutes, Instant now) {
        this.retentionMinutes = retentionMinutes;
        this.expiresAt = now.plusSeconds(retentionMinutes * 60);
    }
}
