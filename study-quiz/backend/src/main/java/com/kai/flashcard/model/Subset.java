package com.kai.flashcard.model;

import java.time.Instant;
import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;

/**
 * A personal sub-set of a set ("bộ con"): only a list of the parent's questions (subset_items), no content of its own.
 * It has its own progress, flags and history (rows keyed by the subset id and the item ids), and is only reachable
 * from its parent: it never appears in the library or in groups.
 */
@Entity
@Table(name = "subsets", indexes = @Index(name = "ix_subsets_parent_owner", columnList = "parent_id, owner_id"))
public class Subset {

    @Id
    private UUID id;

    @Column(name = "parent_id", nullable = false)
    private UUID parentId;

    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;

    @Column(nullable = false, length = 200)
    private String name;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected Subset() {
    }

    public Subset(UUID id, UUID parentId, UUID ownerId, String name, Instant now) {
        this.id = id;
        this.parentId = parentId;
        this.ownerId = ownerId;
        this.name = name;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getParentId() { return parentId; }
    public UUID getOwnerId() { return ownerId; }
    public String getName() { return name; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void update(String name, Instant now) {
        this.name = name;
        this.updatedAt = now;
    }
}
