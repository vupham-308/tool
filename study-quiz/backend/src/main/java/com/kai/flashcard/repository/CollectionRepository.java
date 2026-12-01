package com.kai.flashcard.repository;

import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;

import com.kai.flashcard.model.Collection;

public interface CollectionRepository extends JpaRepository<Collection, UUID> {

    List<Collection> findByOwnerIdOrderByUpdatedAtDesc(UUID ownerId);

    long countByOwnerId(UUID ownerId);
}
