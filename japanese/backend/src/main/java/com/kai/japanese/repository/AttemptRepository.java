package com.kai.japanese.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.japanese.model.Attempt;

public interface AttemptRepository extends JpaRepository<Attempt, UUID> {

    /** Newest first. */
    List<Attempt> findByUserIdAndCourseAndLessonAndSectionOrderByIdDesc(UUID userId, String course, String lesson,
                                                                        int section, Pageable page);
}
