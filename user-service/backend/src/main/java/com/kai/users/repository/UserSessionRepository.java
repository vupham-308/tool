package com.kai.users.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.users.model.UserSession;

public interface UserSessionRepository extends JpaRepository<UserSession, UUID> {

    /** Fetches the user too (1 query) - used when checking every request and when refreshing tokens. */
    @Query("select s from UserSession s join fetch s.user where s.id = :id")
    Optional<UserSession> findWithUser(@Param("id") UUID id);

    @Query("select s from UserSession s where s.user.id = :userId and s.revokedAt is null and s.expiresAt > :now"
            + " order by s.lastUsedAt desc")
    List<UserSession> findActiveByUser(@Param("userId") UUID userId, @Param("now") Instant now);

    @Query(value = "select s from UserSession s join fetch s.user where s.revokedAt is null and s.expiresAt > :now",
            countQuery = "select count(s) from UserSession s where s.revokedAt is null and s.expiresAt > :now")
    Page<UserSession> findAllActive(@Param("now") Instant now, Pageable pageable);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update UserSession s set s.revokedAt = :now, s.revokedReason = :reason"
            + " where s.user.id = :userId and s.revokedAt is null")
    int revokeAll(@Param("userId") UUID userId, @Param("reason") String reason, @Param("now") Instant now);

    @Modifying(flushAutomatically = true, clearAutomatically = true)
    @Query("update UserSession s set s.revokedAt = :now, s.revokedReason = :reason"
            + " where s.user.id = :userId and s.revokedAt is null and s.id <> :keep")
    int revokeAllExcept(@Param("userId") UUID userId, @Param("keep") UUID keep,
                        @Param("reason") String reason, @Param("now") Instant now);

    /** Cleans up sessions revoked / expired long ago (kept for a while for lookups). */
    @Modifying
    @Query("delete from UserSession s where (s.revokedAt is not null and s.revokedAt < :cutoff) or s.expiresAt < :cutoff")
    int purgeBefore(@Param("cutoff") Instant cutoff);
}
