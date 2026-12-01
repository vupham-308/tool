package com.kai.flashcard.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.CollectionSet;

public interface CollectionSetRepository extends JpaRepository<CollectionSet, UUID> {

    List<CollectionSet> findByCollectionIdOrderByPositionAsc(UUID collectionId);

    List<CollectionSet> findByCollectionIdInOrderByPositionAsc(List<UUID> collectionIds);

    @Modifying
    @Query("delete from CollectionSet m where m.collectionId = :collectionId")
    int deleteByCollectionId(@Param("collectionId") UUID collectionId);

    /** A deleted set leaves every group. */
    @Modifying
    @Query("delete from CollectionSet m where m.setId = :setId")
    int deleteBySetId(@Param("setId") UUID setId);
}
