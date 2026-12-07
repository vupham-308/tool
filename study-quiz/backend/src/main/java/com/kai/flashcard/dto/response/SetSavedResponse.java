package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Answer to a partial save: the new version and the ids given to new questions (by the client's ref). */
public record SetSavedResponse(long version, Instant updatedAt, int questionCount, List<Created> created) {

    public record Created(String ref, UUID id) {
    }
}
