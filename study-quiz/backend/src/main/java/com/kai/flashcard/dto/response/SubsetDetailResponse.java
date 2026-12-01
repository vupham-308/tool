package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;

/**
 * A subset with the parent's questions, each under the subset's own item id (progress / flags / history of the
 * subset use these ids). sources: item id -> the parent's question id. parentRole: the caller's role on the parent.
 */
public record SubsetDetailResponse(UUID id, UUID parentId, String parentName, SetKind kind, SetRole parentRole,
                                   String name, Instant createdAt, Instant updatedAt,
                                   List<QuestionResponse> questions, Map<UUID, UUID> sources,
                                   Map<UUID, ProgressResponse> progress, List<UUID> flags) {
}
