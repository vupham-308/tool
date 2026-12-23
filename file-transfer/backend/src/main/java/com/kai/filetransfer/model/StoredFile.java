package com.kai.filetransfer.model;

import java.time.Instant;
import java.util.UUID;

import org.springframework.data.domain.Persistable;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PostLoad;
import jakarta.persistence.PostPersist;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import jakarta.persistence.UniqueConstraint;

import org.hibernate.annotations.Check;

/**
 * A file on R2 (stored_files table, the source of truth: the sweep job deletes expired files on R2 from it).
 * Created / updated by Hibernate (ddl-auto=update); kind / status get enum check constraints automatically.
 */
@Entity
@Table(name = "stored_files",
        uniqueConstraints = {
                @UniqueConstraint(name = "uq_stored_files_key", columnNames = "object_key"),
                @UniqueConstraint(name = "uq_stored_files_share", columnNames = "share_token")
        },
        indexes = {
                @Index(name = "ix_stored_files_expiry", columnList = "status, expires_at"),   // sweep job
                @Index(name = "ix_stored_files_owner", columnList = "owner_id, status")       // per-user list / quota
        })
@Check(name = "ck_stored_files_size", constraints = "size_bytes >= 0")
public class StoredFile implements Persistable<UUID> {

    public enum SourceFeature { MY_FILE, MY_CONSOLE, DEVICE_TRANSFER }
    public enum Kind { TEMP, KEEP }

    public enum Status { UPLOADING, READY, DELETED }

    @Id
    private UUID id;
    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;
    @Column(name = "owner_email", length = 254)
    private String ownerEmail;
    @Column(name = "object_key", nullable = false, length = 300)
    private String objectKey;
    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;
    @Column(name = "content_type", length = 100)
    private String contentType;
    @Column(name = "size_bytes", nullable = false)
    private long sizeBytes;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Kind kind;
    @Enumerated(EnumType.STRING)
    @Column(name = "source_feature", length = 32)
    private SourceFeature sourceFeature;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 12)
    private Status status;
    @Column(name = "upload_id", length = 512)
    private String uploadId;
    @Column(name = "part_size", nullable = false)
    private long partSize;
    @Column(name = "part_count", nullable = false)
    private int partCount;
    @Column(name = "retention_minutes")
    private Long retentionMinutes;
    @Column(name = "share_token", nullable = false, length = 43)
    private String shareToken;
    @Column(name = "download_count", nullable = false)
    private int downloadCount;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "expires_at", nullable = false)
    private Instant expiresAt;
    @Column(name = "deleted_at")
    private Instant deletedAt;
    /** Files uploaded together in one go share this id (My file shows them as one entry); null = alone. */
    @Column(name = "batch_id")
    private UUID batchId;

    @Transient
    private boolean isNew = true;

    protected StoredFile() {
        // for JPA
    }

    public StoredFile(UUID id, UUID ownerId, String ownerEmail, String objectKey, String fileName, String contentType,
                      long sizeBytes, Kind kind, Long retentionMinutes, long partSize, int partCount,
                      String uploadId, String shareToken, Instant now, Instant expiresAt) {
        this.id = id;
        this.ownerId = ownerId;
        this.ownerEmail = ownerEmail;
        this.objectKey = objectKey;
        this.fileName = fileName;
        this.contentType = contentType;
        this.sizeBytes = sizeBytes;
        this.kind = kind;
        this.sourceFeature = kind == Kind.TEMP ? SourceFeature.DEVICE_TRANSFER : SourceFeature.MY_FILE;
        this.retentionMinutes = retentionMinutes;
        this.partSize = partSize;
        this.partCount = partCount;
        this.uploadId = uploadId;
        this.shareToken = shareToken;
        this.status = Status.UPLOADING;
        this.createdAt = now;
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

    /** Zero retention is reserved for Console storage. expiresAt stays populated for the existing NOT NULL
     * schema, but only enforces a deadline while uploading; ready permanent files have no effective expiry. */
    public boolean isPermanent() {
        return status == Status.READY && kind == Kind.KEEP && Long.valueOf(0).equals(retentionMinutes);
    }

    public boolean isAvailable(Instant now) {
        return status == Status.READY && (isPermanent() || expiresAt.isAfter(now));
    }

    public void ready(Instant expiresAt) {
        this.status = Status.READY;
        this.uploadId = null;
        this.expiresAt = expiresAt;
    }

    public void keep(long minutes, Instant expiresAt) {
        if (this.kind == Kind.TEMP) this.sourceFeature = SourceFeature.MY_FILE;
        this.kind = Kind.KEEP;
        this.retentionMinutes = minutes;
        this.expiresAt = expiresAt;
    }

    public void markDeleted(Instant now) {
        this.status = Status.DELETED;
        this.uploadId = null;
        this.deletedAt = now;
    }

    public void setExpiresAt(Instant expiresAt) { this.expiresAt = expiresAt; }
    public void setBatchId(UUID batchId) { this.batchId = batchId; }
    public void countDownload() { this.downloadCount++; }

    @Override
    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getOwnerEmail() { return ownerEmail; }
    public String getObjectKey() { return objectKey; }
    public String getFileName() { return fileName; }
    public String getContentType() { return contentType; }
    public long getSizeBytes() { return sizeBytes; }
    public SourceFeature getSourceFeature() { return sourceFeature; }
    public void setSourceFeature(SourceFeature sourceFeature) { this.sourceFeature = sourceFeature; }
    public Kind getKind() { return kind; }
    public Status getStatus() { return status; }
    public String getUploadId() { return uploadId; }
    public long getPartSize() { return partSize; }
    public int getPartCount() { return partCount; }
    public Long getRetentionMinutes() { return retentionMinutes; }
    public String getShareToken() { return shareToken; }
    public int getDownloadCount() { return downloadCount; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getExpiresAt() { return expiresAt; }
    public Instant getDeletedAt() { return deletedAt; }
    public UUID getBatchId() { return batchId; }
}
