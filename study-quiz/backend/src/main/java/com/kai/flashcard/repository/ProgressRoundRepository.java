package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.ProgressRound;

public interface ProgressRoundRepository extends JpaRepository<ProgressRound, UUID> {

    /** Newest first. */
    List<ProgressRound> findByUserIdAndSetIdOrderByRoundNoDesc(UUID userId, UUID setId);

    Optional<ProgressRound> findByIdAndUserIdAndSetId(UUID id, UUID userId, UUID setId);

    @Query("select max(r.roundNo) from ProgressRound r where r.userId = :userId and r.setId = :setId")
    Integer maxRoundNo(@Param("userId") UUID userId, @Param("setId") UUID setId);

    @Modifying
    @Query("delete from ProgressRound r where r.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    @Modifying
    @Query("delete from ProgressRound r where r.userId = :userId and r.setId = :setId")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);
}
