package com.kai.flashcard.dto.request;

import java.util.List;

/** Creates a set (after importing / creating new). */
public record CreateSetRequest(String name, List<QuestionRequest> questions) {
}
