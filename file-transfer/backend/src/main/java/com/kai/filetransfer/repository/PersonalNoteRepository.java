package com.kai.filetransfer.repository;

import java.util.List;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import com.kai.filetransfer.model.PersonalNote;

public interface PersonalNoteRepository extends JpaRepository<PersonalNote, UUID> {
    List<PersonalNote> findByOwnerIdOrderByUpdatedAtDesc(UUID ownerId);
    long countByOwnerId(UUID ownerId);
}
