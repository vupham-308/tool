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

/**
 * A background job of Edit file (pdf_jobs table): one Stirling-PDF tool run on the server, the result saved to the
 * owner's "My file". The uploaded input waits in a temporary file until a worker takes it; it is never kept.
 */
@Entity
@Table(name = "pdf_jobs", indexes = {
        @Index(name = "ix_pdf_jobs_owner", columnList = "owner_id, created_at"),
        @Index(name = "ix_pdf_jobs_status", columnList = "status")
})
public class PdfJob implements Persistable<UUID> {

    public enum Status { QUEUED, RUNNING, DONE, FAILED }

    @Id
    private UUID id;
    @Column(name = "owner_id", nullable = false)
    private UUID ownerId;
    @Column(name = "owner_email", length = 254)
    private String ownerEmail;
    @Column(name = "owner_admin", nullable = false)
    private boolean ownerAdmin;
    /** Stirling endpoint after /api/v1/, e.g. misc/compress-pdf */
    @Column(name = "tool_path", nullable = false, length = 100)
    private String toolPath;
    /** Name of the tool as shown to the user, e.g. "Nén PDF" */
    @Column(name = "tool_name", nullable = false, length = 100)
    private String toolName;
    /** Result file name without extension (the extension follows what Stirling returns) */
    @Column(name = "file_name", nullable = false, length = 255)
    private String fileName;
    @Column(name = "form_type", nullable = false, length = 200)
    private String formType;
    @Column(name = "input_bytes", nullable = false)
    private long inputBytes;
    @Column(name = "retention_minutes", nullable = false)
    private long retentionMinutes;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 10)
    private Status status;
    @Column(length = 500)
    private String error;
    @Column(name = "result_file_id")
    private UUID resultFileId;
    /** Hidden by the user (cancelled while waiting / error read) */
    @Column(nullable = false)
    private boolean dismissed;
    @Column(name = "created_at", nullable = false, updatable = false)
    private Instant createdAt;
    @Column(name = "started_at")
    private Instant startedAt;
    @Column(name = "finished_at")
    private Instant finishedAt;

    @Transient
    private boolean isNew = true;

    protected PdfJob() {
        // for JPA
    }

    public PdfJob(UUID id, UUID ownerId, String ownerEmail, boolean ownerAdmin, String toolPath, String toolName,
                  String fileName, String formType, long inputBytes, long retentionMinutes, Instant now) {
        this.id = id;
        this.ownerId = ownerId;
        this.ownerEmail = ownerEmail;
        this.ownerAdmin = ownerAdmin;
        this.toolPath = toolPath;
        this.toolName = toolName;
        this.fileName = fileName;
        this.formType = formType;
        this.inputBytes = inputBytes;
        this.retentionMinutes = retentionMinutes;
        this.status = Status.QUEUED;
        this.createdAt = now;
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

    public boolean isActive() {
        return status == Status.QUEUED || status == Status.RUNNING;
    }

    public void start(Instant now) {
        this.status = Status.RUNNING;
        this.startedAt = now;
    }

    public void done(UUID resultFileId, Instant now) {
        this.status = Status.DONE;
        this.resultFileId = resultFileId;
        this.finishedAt = now;
    }

    public void fail(String error, Instant now) {
        this.status = Status.FAILED;
        this.error = error == null ? null : error.length() > 500 ? error.substring(0, 500) : error;
        this.finishedAt = now;
    }

    public void dismiss() {
        this.dismissed = true;
    }

    @Override
    public UUID getId() { return id; }
    public UUID getOwnerId() { return ownerId; }
    public String getOwnerEmail() { return ownerEmail; }
    public boolean isOwnerAdmin() { return ownerAdmin; }
    public String getToolPath() { return toolPath; }
    public String getToolName() { return toolName; }
    public String getFileName() { return fileName; }
    public String getFormType() { return formType; }
    public long getInputBytes() { return inputBytes; }
    public long getRetentionMinutes() { return retentionMinutes; }
    public Status getStatus() { return status; }
    public String getError() { return error; }
    public UUID getResultFileId() { return resultFileId; }
    public boolean isDismissed() { return dismissed; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getStartedAt() { return startedAt; }
    public Instant getFinishedAt() { return finishedAt; }
}
