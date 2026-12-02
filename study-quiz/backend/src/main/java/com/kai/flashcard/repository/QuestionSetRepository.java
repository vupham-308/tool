package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.QuestionSet;
import org.springframework.data.jpa.repository.Query;

public interface QuestionSetRepository extends JpaRepository<QuestionSet, UUID> {

    List<QuestionSet> findByOwnerIdOrderByUpdatedAtDesc(UUID ownerId);

    Optional<QuestionSet> findByIdAndOwnerId(UUID id, UUID ownerId);

    long countByOwnerId(UUID ownerId);

    /** Number of people owning at least one set (admin statistics). */
    @Query("select count(distinct s.ownerId) from QuestionSet s")
    long countOwners();

    /** Admin: every set, optionally filtered by set name / owner email (q lower-case, "" = all), most recently edited first. */
    @Query("select s from QuestionSet s where :q = '' or lower(s.name) like concat('%', :q, '%') "
            + "or lower(coalesce(s.ownerEmail, '')) like concat('%', :q, '%') order by s.updatedAt desc")
    Page<QuestionSet> adminSearch(@Param("q") String q, Pageable page);
}
