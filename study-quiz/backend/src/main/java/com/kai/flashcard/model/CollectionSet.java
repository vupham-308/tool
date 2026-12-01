package com.kai.flashcard.model;

import java.util.UUID;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/** A set inside a group, at a position. A set can be in many groups. */
@Entity
@Table(name = "collection_sets",
        uniqueConstraints = @UniqueConstraint(name = "uq_collection_sets", columnNames = {"collection_id", "set_id"}),
        indexes = @Index(name = "ix_collection_sets_set", columnList = "set_id"))
public class CollectionSet {

    @Id
    private UUID id;

    @Column(name = "collection_id", nullable = false)
    private UUID collectionId;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    @Column(nullable = false)
    private int position;

    protected CollectionSet() {
    }

    public CollectionSet(UUID id, UUID collectionId, UUID setId, int position) {
        this.id = id;
        this.collectionId = collectionId;
        this.setId = setId;
        this.position = position;
    }

    public UUID getId() { return id; }
    public UUID getCollectionId() { return collectionId; }
    public UUID getSetId() { return setId; }
    public int getPosition() { return position; }
}
