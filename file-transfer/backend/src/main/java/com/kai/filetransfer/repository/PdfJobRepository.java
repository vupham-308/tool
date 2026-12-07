package com.kai.filetransfer.repository;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.filetransfer.model.PdfJob;

public interface PdfJobRepository extends JpaRepository<PdfJob, UUID> {

    List<PdfJob> findTop50ByOwnerIdAndDismissedFalseAndCreatedAtAfterOrderByCreatedAtDesc(UUID ownerId, Instant after);

    long countByOwnerIdAndStatusIn(UUID ownerId, Collection<PdfJob.Status> statuses);

    long countByStatusIn(Collection<PdfJob.Status> statuses);

    List<PdfJob> findByStatusIn(Collection<PdfJob.Status> statuses);

    /** Jobs waiting before this one (its place in the queue). */
    @Query("select count(j) from PdfJob j where j.status = :queued and j.createdAt < :at")
    long countQueuedBefore(@Param("queued") PdfJob.Status queued, @Param("at") Instant at);

    @Modifying
    @Query("delete from PdfJob j where j.createdAt < :before and j.status in :finished")
    int deleteFinishedBefore(@Param("before") Instant before, @Param("finished") Collection<PdfJob.Status> finished);
}
