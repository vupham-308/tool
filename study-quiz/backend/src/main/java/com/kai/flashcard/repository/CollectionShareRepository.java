package com.kai.flashcard.repository;

import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.CollectionShare;

public interface CollectionShareRepository extends JpaRepository<CollectionShare, UUID> {

    Optional<CollectionShare> findByCollectionIdAndGranteeEmail(UUID collectionId, String granteeEmail);

    Optional<CollectionShare> findByIdAndCollectionId(UUID id, UUID collectionId);

    List<CollectionShare> findByCollectionIdOrderByCreatedAtAsc(UUID collectionId);

    long countByCollectionId(UUID collectionId);

    /** Groups shared with this email and not yet bound to an account, or bound to exactly this account. */
    @Query("select s from CollectionShare s where s.granteeEmail = :email and (s.granteeUserId is null or s.granteeUserId = :userId)")
    List<CollectionShare> findForGrantee(@Param("email") String email, @Param("userId") UUID userId);

    /**
     * Shares giving this person access to a set through a group: the set is in a group shared with them, and the group's
     * owner also owns the set (a group never passes on someone else's set).
     */
    @Query("""
            select s from CollectionShare s, CollectionSet m, Collection c, QuestionSet q
            where m.setId = :setId and q.id = m.setId and c.id = m.collectionId and c.ownerId = q.ownerId
              and s.collectionId = c.id and s.granteeEmail = :email
              and (s.granteeUserId is null or s.granteeUserId = :userId)""")
    List<CollectionShare> findGrantingSet(@Param("setId") UUID setId, @Param("email") String email,
                                          @Param("userId") UUID userId);

    @Modifying
    @Query("delete from CollectionShare s where s.collectionId = :collectionId")
    int deleteByCollectionId(@Param("collectionId") UUID collectionId);
}
