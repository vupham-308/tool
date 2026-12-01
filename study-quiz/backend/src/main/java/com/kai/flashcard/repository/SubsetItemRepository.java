package com.kai.flashcard.repository;

import java.util.Collection;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.flashcard.model.SubsetItem;

public interface SubsetItemRepository extends JpaRepository<SubsetItem, UUID> {

    List<SubsetItem> findBySubsetIdOrderByPositionAsc(UUID subsetId);

    List<SubsetItem> findBySubsetIdIn(Collection<UUID> subsetIds);

    List<SubsetItem> findByQuestionIdIn(Collection<UUID> questionIds);

    @Modifying
    @Query("delete from SubsetItem i where i.subsetId in :ids")
    int deleteBySubsetIdIn(@Param("ids") Collection<UUID> subsetIds);
}
