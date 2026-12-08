package com.kai.japanese.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.japanese.model.Answer;

public interface AnswerRepository extends JpaRepository<Answer, Answer.Key> {

    List<Answer> findByUserIdAndCourseOrderByLessonAscSectionAsc(UUID userId, String course);
}
