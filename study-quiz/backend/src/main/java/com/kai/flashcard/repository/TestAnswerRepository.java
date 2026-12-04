package com.kai.flashcard.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.TestAnswer;

public interface TestAnswerRepository extends JpaRepository<TestAnswer, TestAnswer.Key> {

    List<TestAnswer> findByAttemptIdOrderByPositionAsc(UUID attemptId);

    @Modifying
    @Query("delete from TestAnswer a where a.attemptId in :ids")
    int deleteByAttemptIdIn(@Param("ids") Collection<UUID> ids);

    /** Every test of the set (all users); before deleting the attempts, the query relies on their ids. */
    @Modifying
    @Query("delete from TestAnswer a where a.attemptId in (select t.id from TestAttempt t where t.setId = :setId)")
    int deleteBySetId(@Param("setId") UUID setId);

    /** One user's tests in the set (revoked access / left the set). */
    @Modifying
    @Query("delete from TestAnswer a where a.attemptId in "
            + "(select t.id from TestAttempt t where t.userId = :userId and t.setId = :setId)")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);
}
