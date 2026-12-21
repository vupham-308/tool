package com.kai.filetransfer.model;

import java.time.Instant;
import java.util.UUID;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/** Permanent named notes, separate from the expiring text snippets in My file. */
@Entity
@Table(name = "personal_notes", indexes = @Index(name = "ix_personal_notes_owner", columnList = "owner_id, updated_at"))
public class PersonalNote {
    @Id private UUID id;
    @Column(name = "owner_id", nullable = false, updatable = false) private UUID ownerId;
    @Column(nullable = false, length = 200) private String title;
    @Column(nullable = false, columnDefinition = "TEXT") private String content;
    @Column(name = "created_at", nullable = false, updatable = false) private Instant createdAt;
    @Column(name = "updated_at", nullable = false) private Instant updatedAt;
    @Version private Long version;

    protected PersonalNote() { }

    public PersonalNote(UUID id, UUID ownerId, String title, String content, Instant now) {
        this.id = id;
        this.ownerId = ownerId;
        this.createdAt = now;
        edit(title, content, now);
    }

    public void edit(String title, String content, Instant now) {
        this.title = title;
        this.content = content;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getTitle() { return title; }
    public String getContent() { return content; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
    public Long getVersion() { return version; }
}
