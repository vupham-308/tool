package com.kai.flashcard.dto.response;

import java.util.Map;
import java.util.UUID;

/**
 * A finished round + the final answer of each question in it, by question id
 * (same shape as the progress of GET /api/sets/{id}). Questions since removed from the set still appear here.
 */
public record RoundDetailResponse(RoundResponse round, Map<UUID, ProgressResponse> progress) {
}
