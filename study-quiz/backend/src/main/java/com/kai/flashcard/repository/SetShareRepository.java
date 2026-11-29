package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.SetShare;

public interface SetShareRepository extends JpaRepository<SetShare, UUID> {

    Optional<SetShare> findBySetIdAndGranteeEmail(UUID setId, String granteeEmail);

    Optional<SetShare> findByIdAndSetId(UUID id, UUID setId);

    List<SetShare> findBySetIdOrderByCreatedAtAsc(UUID setId);

    long countBySetId(UUID setId);

    /** Set shared with this email and not yet bound to an account, or bound to exactly this account. */
    @Query("select s from SetShare s where s.granteeEmail = :email and (s.granteeUserId is null or s.granteeUserId = :userId)")
    List<SetShare> findForGrantee(@Param("email") String email, @Param("userId") UUID userId);

    @Modifying
    @Query("delete from SetShare s where s.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);

    /** Shares the recipient opened at least once. */
    long countByGranteeUserIdIsNotNull();
}
