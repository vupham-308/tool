package com.kai.flashcard.dto.request;

import java.util.List;

/** Replaces the whole set. version: from the latest read; mismatch = 409 (the set was edited elsewhere). */
public record UpdateSetRequest(String name, Long version, List<QuestionRequest> questions) {
}
