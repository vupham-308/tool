package com.kai.filetransfer.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.filetransfer.model.Note;

public record NoteResponse(UUID id, String text, Instant createdAt, Instant expiresAt, long retentionMinutes) {

    public static NoteResponse of(Note n) {
        return new NoteResponse(n.getId(), n.getText(), n.getCreatedAt(), n.getExpiresAt(), n.getRetentionMinutes());
    }
}
