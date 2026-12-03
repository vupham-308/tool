package com.kai.filetransfer.repository;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import com.kai.filetransfer.model.Note;

public interface NoteRepository extends JpaRepository<Note, UUID> {

    @Query("select n from Note n where n.ownerId = :owner and n.expiresAt > :now order by n.createdAt desc")
    List<Note> findLive(@Param("owner") UUID owner, @Param("now") Instant now);

    @Query("select count(n) from Note n where n.ownerId = :owner and n.expiresAt > :now")
    long countLive(@Param("owner") UUID owner, @Param("now") Instant now);

    List<Note> findByExpiresAtAfter(Instant now);

    @Modifying
    @Query("delete from Note n where n.expiresAt <= :now")
    int deleteExpired(@Param("now") Instant now);
}
