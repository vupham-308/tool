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

/**
 * A user's group of sets (e.g. "PRM393 – all exams"). Only links: a set can be in many groups, deleting a group
 * keeps its sets. Shared by email like a set (see {@link CollectionShare}); sharing a group only passes on access to
 * the sets owned by the group's owner.
 */
@Entity
@Table(name = "collections", indexes = @Index(name = "ix_collections_owner", columnList = "owner_id, updated_at"))
public class Collection {

    @Id
    private UUID id;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(name = "owner_email", length = 254)
    private String ownerEmail;

    @Column(nullable = false, length = 200)
    private String name;

    /** Which tab the group is listed in (sets of the same kind only). */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private SetKind kind;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Collection() {
    }

    public Collection(UUID id, UUID ownerId, String ownerEmail, String name, SetKind kind, Instant now) {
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
    public SetKind getKind() { return kind; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void rename(String name, Instant now) {
        this.name = name;
        this.updatedAt = now;
    }

    public void touch(Instant now) { this.updatedAt = now; }
}
