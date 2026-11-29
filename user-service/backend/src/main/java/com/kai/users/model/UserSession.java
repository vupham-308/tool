package com.kai.users.model;

import java.time.Instant;
import java.util.UUID;

import org.springframework.data.domain.Persistable;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;

import org.hibernate.annotations.OnDelete;
import org.hibernate.annotations.OnDeleteAction;

import com.kai.users.util.UuidV8;

/**
 * A sign-in session (sessions table, one row per sign-in / device). Created / updated by Hibernate (ddl-auto=update).
 * Only the SHA-256 of the refresh token secret is stored, never the token itself.
 */
@Entity
@Table(name = "sessions", indexes = {
        @Index(name = "ix_sessions_user", columnList = "user_id"),
        @Index(name = "ix_sessions_expires", columnList = "expires_at"),
        @Index(name = "ix_sessions_last_used", columnList = "last_used_at")
})
public class UserSession implements Persistable<UUID> {

    @Id
    private UUID id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    @OnDelete(action = OnDeleteAction.CASCADE)       // deleting a user deletes their sessions in the database
    private User user;

    @Column(name = "refresh_hash", nullable = false, length = 64)
    private String refreshHash;

    @Column(name = "prev_refresh_hash", length = 64)
    private String prevRefreshHash;

    @Column(name = "rotated_at")
    private Instant rotatedAt;

    @Column(name = "device_name", length = 100)
    private String deviceName;

    @Column(name = "user_agent", length = 300)
    private String userAgent;

    @Column(length = 64)
    private String ip;

    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;

    @Column(name = "last_used_at", nullable = false)
    private Instant lastUsedAt;

    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;

    @Column(name = "revoked_at")
    private Instant revokedAt;

    @Column(name = "revoked_reason", length = 30)
    private String revokedReason;

    @Transient
    private boolean isNew = true;

    protected UserSession() {
        // for JPA
    }

    public UserSession(User user, String refreshHash, String deviceName, String userAgent, String ip,
                       Instant now, Instant expiresAt) {
        this.id = UuidV8.next();
        this.user = user;
        this.refreshHash = refreshHash;
        this.deviceName = deviceName;
        this.userAgent = userAgent;
        this.ip = ip;
        this.createdAt = now;
        this.lastUsedAt = now;
        this.expiresAt = expiresAt;
    }

    @PostLoad
    @PostPersist
    void markNotNew() {
        this.isNew = false;
    }

    @Override
    public boolean isNew() {
        return isNew;
    }

    public boolean isActive(Instant now) {
        return revokedAt == null && expiresAt.isAfter(now);
    }

    /** Switches to a new refresh token; keeps the old hash to detect reuse of the old token. */
    public void rotate(String newHash, String ip, Instant now, Instant newExpiry) {
        this.prevRefreshHash = this.refreshHash;
        this.refreshHash = newHash;
        this.rotatedAt = now;
        this.lastUsedAt = now;
        this.expiresAt = newExpiry;
        if (ip != null) this.ip = ip;
    }

    public void revoke(String reason, Instant now) {
        if (revokedAt == null) {
            this.revokedAt = now;
            this.revokedReason = reason;
        }
    }

    @Override
    public UUID getId() { return id; }
    public User getUser() { return user; }
    public String getRefreshHash() { return refreshHash; }
    public String getPrevRefreshHash() { return prevRefreshHash; }
    public Instant getRotatedAt() { return rotatedAt; }
    public String getDeviceName() { return deviceName; }
    public String getUserAgent() { return userAgent; }
    public String getIp() { return ip; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getLastUsedAt() { return lastUsedAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getRevokedAt() { return revokedAt; }
    public String getRevokedReason() { return revokedReason; }
}
