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

    List<StoredFile> findByOwnerIdAndSourceFeatureAndStatusInOrderByCreatedAtDesc(
            UUID ownerId, StoredFile.SourceFeature sourceFeature, Collection<StoredFile.Status> statuses);

    Page<StoredFile> findByStatusIn(Collection<StoredFile.Status> statuses, Pageable pageable);

    /** Space used (uploading + ready) by one user. */
    @Query("select coalesce(sum(f.sizeBytes), 0) from StoredFile f where f.ownerId = :owner and f.status <> :deleted")
    long usedBytes(@Param("owner") UUID owner, @Param("deleted") StoredFile.Status deleted);

    /** Admin storage page: [status, file count, total bytes] per status (deleted files left out). */
    @Query("select f.status, count(f), coalesce(sum(f.sizeBytes), 0) from StoredFile f where f.status <> :deleted group by f.status")
    List<Object[]> totalsByStatus(@Param("deleted") StoredFile.Status deleted);

    /** Admin storage page: [owner id, owner e-mail, file count, total bytes], biggest users first. */
    @Query("select f.ownerId, max(f.ownerEmail), count(f), coalesce(sum(f.sizeBytes), 0) from StoredFile f "
            + "where f.status <> :deleted group by f.ownerId order by coalesce(sum(f.sizeBytes), 0) desc")
    List<Object[]> topOwners(@Param("deleted") StoredFile.Status deleted, Pageable limit);

    /** Files not yet deleted that are past their expiry, oldest first. */
    @Query("select f from StoredFile f where f.status <> :deleted and f.expiresAt < :now "
            + "and (f.retentionMinutes is null or f.retentionMinutes <> 0 or f.status <> 'READY') order by f.expiresAt")
    List<StoredFile> findExpired(@Param("deleted") StoredFile.Status deleted, @Param("now") Instant now, Pageable limit);
}
