package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.flashcard.model.QuestionSet;
import org.springframework.data.jpa.repository.Query;

public interface QuestionSetRepository extends JpaRepository<QuestionSet, UUID> {

    List<QuestionSet> findByOwnerIdOrderByUpdatedAtDesc(UUID ownerId);

    Optional<QuestionSet> findByIdAndOwnerId(UUID id, UUID ownerId);

    long countByOwnerId(UUID ownerId);

    /** Number of people owning at least one set (admin statistics). */
    @Query("select count(distinct s.ownerId) from QuestionSet s")
    long countOwners();
}
