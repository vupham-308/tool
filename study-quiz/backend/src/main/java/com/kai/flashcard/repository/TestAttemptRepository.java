package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.TestAttempt;
import com.kai.flashcard.model.TestStatus;

public interface TestAttemptRepository extends JpaRepository<TestAttempt, UUID> {

    List<TestAttempt> findByUserIdAndSetIdAndStatus(UUID userId, UUID setId, TestStatus status);

    /** Handed-in tests, newest first. */
    List<TestAttempt> findByUserIdAndSetIdAndStatusOrderBySubmittedAtDesc(UUID userId, UUID setId, TestStatus status);

    Optional<TestAttempt> findByIdAndUserIdAndSetId(UUID id, UUID userId, UUID setId);

    @Modifying
    @Query("delete from TestAttempt t where t.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    @Modifying
    @Query("delete from TestAttempt t where t.userId = :userId and t.setId = :setId")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);
}
