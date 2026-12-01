package com.kai.flashcard.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.QuestionFlag;

public interface QuestionFlagRepository extends JpaRepository<QuestionFlag, QuestionFlag.Key> {

    @Query("select f.questionId from QuestionFlag f where f.userId = :userId and f.setId = :setId")
    List<UUID> findQuestionIds(@Param("userId") UUID userId, @Param("setId") UUID setId);

    @Modifying
    @Query("delete from QuestionFlag f where f.userId = :userId and f.setId = :setId")
    int deleteByUserIdAndSetId(@Param("userId") UUID userId, @Param("setId") UUID setId);

    @Modifying
    @Query("delete from QuestionFlag f where f.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    @Modifying
    @Query("delete from QuestionFlag f where f.questionId in :ids")
    int deleteByQuestionIdIn(@Param("ids") Collection<UUID> ids);
}
