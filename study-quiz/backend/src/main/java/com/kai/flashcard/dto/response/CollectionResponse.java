package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;

/**
 * A group in the library. role: OWNER, or EDITOR / VIEWER when shared with me. setIds: its sets in order; a set the
 * caller cannot open (someone else's set in a group shared with them) is listed too, and the UI shows it as locked.
 */
public record CollectionResponse(UUID id, String name, SetKind kind, SetRole role, String ownerEmail, List<UUID> setIds,
                                 Instant createdAt, Instant updatedAt) {
}
