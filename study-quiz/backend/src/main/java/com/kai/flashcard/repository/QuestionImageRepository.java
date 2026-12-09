package com.kai.flashcard.repository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

import com.kai.flashcard.model.QuestionImage;

public interface QuestionImageRepository extends JpaRepository<QuestionImage, UUID> {

    long countByOwnerId(UUID ownerId);

    @Query("select coalesce(sum(i.bytes), 0) from QuestionImage i where i.ownerId = :ownerId")
    long sumBytesByOwnerId(UUID ownerId);

    /** Oldest first: candidates for the cleanup (uploaded before the cut-off). */
    List<QuestionImage> findByCreatedAtBeforeOrderByCreatedAtAsc(Instant before, Pageable page);

    /**
     * Contents of the questions that refer to an uploaded image (the JSON text, read as a string on both
     * PostgreSQL jsonb and H2 JSON).
     */
    @Query(value = "select cast(content as varchar) from questions where cast(content as varchar) like '%img:%'",
            nativeQuery = true)
    List<String> contentsWithUploadedImage();
}
