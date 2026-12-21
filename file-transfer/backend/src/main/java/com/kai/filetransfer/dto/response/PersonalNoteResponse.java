package com.kai.filetransfer.dto.response;

import java.time.Instant;
import java.util.UUID;
import com.kai.filetransfer.model.PersonalNote;

public record PersonalNoteResponse(UUID id, String title, String content, Long version, Instant createdAt, Instant updatedAt) {
    public static PersonalNoteResponse of(PersonalNote n) {
        return new PersonalNoteResponse(n.getId(), n.getTitle(), n.getContent(), n.getVersion(), n.getCreatedAt(), n.getUpdatedAt());
    }
    public record Summary(UUID id, String title, String preview, Long version, Instant updatedAt) {
        public static Summary of(PersonalNote n) {
            String text = n.getContent();
            return new Summary(n.getId(), n.getTitle(), text.substring(0, Math.min(160, text.length())), n.getVersion(), n.getUpdatedAt());
        }
    }
}
