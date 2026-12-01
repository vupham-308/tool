package com.kai.flashcard.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.flashcard.model.Subset;

public interface SubsetRepository extends JpaRepository<Subset, UUID> {

    List<Subset> findByParentIdAndOwnerIdOrderByCreatedAtAsc(UUID parentId, UUID ownerId);

    List<Subset> findByParentId(UUID parentId);

    long countByParentIdAndOwnerId(UUID parentId, UUID ownerId);
}
