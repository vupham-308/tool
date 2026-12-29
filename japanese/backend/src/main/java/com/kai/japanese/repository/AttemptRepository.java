package com.kai.japanese.repository;

import java.time.Instant;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;

import com.kai.japanese.model.Attempt;

public interface AttemptRepository extends JpaRepository<Attempt, UUID> {

    Optional<Attempt> findFirstByUserIdAndCourseAndLessonAndSectionOrderByCreatedAtDescIdDesc(
            UUID userId, String course, String lesson, int section);

    @Modifying
    @Query("""
            insert into Attempt (id, userId, course, lesson, section, picks, scoreOk, scoreAll, createdAt)
            values (:id, :user, :course, :lesson, :section, :picks, :ok, :all, :at)
            on conflict (userId, course, lesson, section) do update set
                picks = excluded.picks, scoreOk = excluded.scoreOk, scoreAll = excluded.scoreAll,
                createdAt = excluded.createdAt
            where createdAt <= excluded.createdAt
            """)
    void saveLatest(UUID id, UUID user, String course, String lesson, int section, String picks, int ok, int all, Instant at);
}
