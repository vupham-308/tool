package com.kai.flashcard.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.ProgressHistory;

public interface ProgressHistoryRepository extends JpaRepository<ProgressHistory, ProgressHistory.Key> {

    List<ProgressHistory> findByRoundId(UUID roundId);

    @Modifying
    @Query("delete from ProgressHistory h where h.roundId in :roundIds")
    int deleteByRoundIdIn(@Param("roundIds") Collection<UUID> roundIds);

    /** Deletes every round's history of the set (all users), used when deleting the set. */
    @Modifying
    @Query("delete from ProgressHistory h where h.roundId in (select r.id from ProgressRound r where r.setId = :setId)")
    int deleteBySetId(@Param("setId") UUID setId);

    /** Deletes one user's history in the set (revoked access / left the set). */
    @Modifying
    @Query("delete from ProgressHistory h where h.roundId in "
            + "(select r.id from ProgressRound r where r.userId = :userId and r.setId = :setId)")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);
}
