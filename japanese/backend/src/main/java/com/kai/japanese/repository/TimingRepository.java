package com.kai.japanese.repository;

import java.util.List;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.japanese.model.Timing;

public interface TimingRepository extends JpaRepository<Timing, Timing.Key> {

    List<Timing> findByCourseAndLessonOrderBySectionAsc(String course, String lesson);
}
