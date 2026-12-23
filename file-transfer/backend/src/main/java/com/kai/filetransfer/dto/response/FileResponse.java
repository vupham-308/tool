package com.kai.filetransfer.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.filetransfer.model.StoredFile;

public record FileResponse(UUID id, String name, long size, String type, StoredFile.Kind kind, StoredFile.Status status,
                      Instant createdAt, Instant expiresAt, Long retentionMinutes, String shareToken,
                      int downloadCount, String ownerEmail, UUID batch, StoredFile.SourceFeature sourceFeature) {
    public static FileResponse of(StoredFile f) {
        return new FileResponse(f.getId(), f.getFileName(), f.getSizeBytes(), f.getContentType(), f.getKind(),
                f.getStatus(), f.getCreatedAt(), f.isPermanent() ? null : f.getExpiresAt(), f.getRetentionMinutes(), f.getShareToken(),
                f.getDownloadCount(), f.getOwnerEmail(), f.getBatchId(), f.getSourceFeature());
    }
}
