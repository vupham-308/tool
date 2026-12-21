package com.kai.filetransfer.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.filetransfer.model.StoredFile;

/**
 * One file in the admin list: management data only (name, size, owner, status, expiry).
 * No shareToken / download link: ADMIN cannot download other people's files.
 */
public record AdminFileResponse(UUID id, String name, long size, String type, StoredFile.Kind kind,
                                StoredFile.Status status, Instant createdAt, Instant expiresAt, Long retentionMinutes,
                                int downloadCount, UUID ownerId, String ownerEmail) {

    public static AdminFileResponse of(StoredFile f) {
        return new AdminFileResponse(f.getId(), f.getFileName(), f.getSizeBytes(), f.getContentType(), f.getKind(),
                f.getStatus(), f.getCreatedAt(), f.isPermanent() ? null : f.getExpiresAt(), f.getRetentionMinutes(), f.getDownloadCount(),
                f.getOwnerId(), f.getOwnerEmail());
    }
}
