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
import jakarta.persistence.UniqueConstraint;

/**
 * The owner shares a group with another account by email (same rules as {@link SetShare}: the account is bound on
 * first sight). The recipient gets the permission on every set of the group that the group's owner also owns.
 */
@Entity
@Table(name = "collection_shares",
        uniqueConstraints = @UniqueConstraint(name = "uq_collection_shares_email", columnNames = {"collection_id", "grantee_email"}),
        indexes = {
                @Index(name = "ix_collection_shares_email", columnList = "grantee_email"),
                @Index(name = "ix_collection_shares_user", columnList = "grantee_user_id")
        })
public class CollectionShare {

    @Id
    private UUID id;

    @Column(name = "collection_id", nullable = false)
    private UUID collectionId;

    @Column(name = "grantee_email", nullable = false, length = 254)
    private String granteeEmail;

    @Column(name = "grantee_user_id")
    private UUID granteeUserId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private SharePermission permission;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected CollectionShare() {
    }

    public CollectionShare(UUID id, UUID collectionId, String granteeEmail, SharePermission permission, Instant now) {
        this.id = id;
        this.collectionId = collectionId;
        this.granteeEmail = granteeEmail;
        this.permission = permission;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getCollectionId() { return collectionId; }
    public String getGranteeEmail() { return granteeEmail; }
    public UUID getGranteeUserId() { return granteeUserId; }
    public SharePermission getPermission() { return permission; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    public void bind(UUID userId) { this.granteeUserId = userId; }

    public void changePermission(SharePermission permission, Instant now) {
        this.permission = permission;
        this.updatedAt = now;
    }
}
