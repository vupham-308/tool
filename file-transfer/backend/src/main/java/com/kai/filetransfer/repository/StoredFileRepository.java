package com.kai.filetransfer.repository;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.filetransfer.model.StoredFile;

public interface StoredFileRepository extends JpaRepository<StoredFile, UUID> {

    Optional<StoredFile> findByShareToken(String shareToken);

    List<StoredFile> findByOwnerIdAndStatusInOrderByCreatedAtDesc(UUID ownerId, Collection<StoredFile.Status> statuses);

    Page<StoredFile> findByStatusIn(Collection<StoredFile.Status> statuses, Pageable pageable);

    /** Space used (uploading + ready) by one user. */
    @Query("select coalesce(sum(f.sizeBytes), 0) from StoredFile f where f.ownerId = :owner and f.status <> :deleted")
    long usedBytes(@Param("owner") UUID owner, @Param("deleted") StoredFile.Status deleted);

    /** Files not yet deleted that are past their expiry, oldest first. */
    @Query("select f from StoredFile f where f.status <> :deleted and f.expiresAt < :now order by f.expiresAt")
    List<StoredFile> findExpired(@Param("deleted") StoredFile.Status deleted, @Param("now") Instant now, Pageable limit);
}
