package com.kai.flashcard.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.QuestionProgress;

public interface QuestionProgressRepository extends JpaRepository<QuestionProgress, QuestionProgress.Key> {

    List<QuestionProgress> findByUserIdAndSetId(UUID userId, UUID setId);

    @Query("select new com.kai.flashcard.repository.CorrectCount(p.setId, count(p)) "
            + "from QuestionProgress p where p.userId = :userId and p.correct = true group by p.setId")
    List<CorrectCount> countCorrectBySet(@Param("userId") UUID userId);

    /** Questions the user has answered (right or wrong) in each set: "Đã làm x/y". */
    @Query("select new com.kai.flashcard.repository.CorrectCount(p.setId, count(p)) "
            + "from QuestionProgress p where p.userId = :userId group by p.setId")
    List<CorrectCount> countAnsweredBySet(@Param("userId") UUID userId);

    /** Clears the persistence context: rows can be inserted again with the same ids in the same transaction. */
    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("delete from QuestionProgress p where p.userId = :userId and p.setId = :setId")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);

    @Modifying
    @Query("delete from QuestionProgress p where p.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    @Modifying
    @Query("delete from QuestionProgress p where p.questionId in :ids")
    int deleteByQuestionIdIn(@Param("ids") Collection<UUID> ids);

    /** Number of people with progress (admin statistics). */
    @Query("select count(distinct p.userId) from QuestionProgress p")
    long countLearners();
}
