package com.kai.flashcard.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionType;

public interface QuestionRepository extends JpaRepository<Question, UUID> {

    List<Question> findBySetIdOrderByPositionAsc(UUID setId);

    @Modifying
    @Query("delete from Question q where q.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    long countByType(QuestionType type);
}
