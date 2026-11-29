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
 * The owner shares a set with another account, identified by email (claim "email" of the user-service token).
 * The first time the recipient opens the set, granteeUserId is set from the "sub" claim: from then on the id must
 * match too, so an account recreated with the same email does not inherit the old access.
 */
@Entity
@Table(name = "set_shares",
        uniqueConstraints = @UniqueConstraint(name = "uq_set_shares_email", columnNames = {"set_id", "grantee_email"}),
        indexes = {
                @Index(name = "ix_set_shares_email", columnList = "grantee_email"),
                @Index(name = "ix_set_shares_user", columnList = "grantee_user_id")
        })
public class SetShare {

    @Id
    private UUID id;

    @Column(name = "set_id", nullable = false)
    private UUID setId;

    /** Lowercase, trimmed. */
    @Column(name = "grantee_email", nullable = false, length = 254)
    private String granteeEmail;

    /** null = the recipient has never opened the set. */
    @Column(name = "grantee_user_id")
    private UUID granteeUserId;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private SharePermission permission;

    @Column(name = "created_at", nullable = false)
    private Instant createdAt;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected SetShare() {
    }

    public SetShare(UUID id, UUID setId, String granteeEmail, SharePermission permission, Instant now) {
        this.id = id;
        this.setId = setId;
        this.granteeEmail = granteeEmail;
        this.permission = permission;
        this.createdAt = now;
        this.updatedAt = now;
    }

    public UUID getId() { return id; }
    public UUID getSetId() { return setId; }
    public String getGranteeEmail() { return granteeEmail; }
    public UUID getGranteeUserId() { return granteeUserId; }
    public SharePermission getPermission() { return permission; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }

    /** Binds the recipient's account on first open. */
    public void bind(UUID userId) { this.granteeUserId = userId; }

    public void changePermission(SharePermission permission, Instant now) {
        this.permission = permission;
        this.updatedAt = now;
    }
}
