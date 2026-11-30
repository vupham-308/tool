package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;

/** A user's question set (owner_id = sub claim of the user-service token). */
@Entity
@Table(name = "question_sets", indexes = @Index(name = "ix_question_sets_owner", columnList = "owner_id, updated_at"))
public class QuestionSet {

    @Id
    private UUID id;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    /** Owner email at creation (claim "email"), shown to people it is shared with. Sets created before this column: null. */
    @Column(name = "owner_email", length = 254)
    private String ownerEmail;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(name = "question_count", nullable = false)
    private int questionCount;

    /** Flashcard or quiz set. Sets created before this column: null, read as FLASHCARD. */
    @Enumerated(EnumType.STRING)
    @Column(length = 16)
    private SetKind kind;

    /** Optimistic lock: bumped on every edit; sent with edits so another tab / device's changes are not overwritten. */
    @Version
    @Column(nullable = false)
    private long version;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected QuestionSet() {
    }

    public QuestionSet(UUID id, UUID ownerId, String ownerEmail, String name, SetKind kind, Instant now) {
        this.id = id;
        this.ownerId = ownerId;
        this.ownerEmail = ownerEmail;
        this.name = name;
        this.kind = kind;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getOwnerEmail() { return ownerEmail; }
    public String getName() { return name; }
    public int getQuestionCount() { return questionCount; }
    public SetKind getKind() { return kind == null ? SetKind.FLASHCARD : kind; }
    public long getVersion() { return version; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void setName(String name) { this.name = name; }
    public void setQuestionCount(int questionCount) { this.questionCount = questionCount; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
