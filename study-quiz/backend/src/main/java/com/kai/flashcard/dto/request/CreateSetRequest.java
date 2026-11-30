package com.kai.flashcard.dto.request;

import java.util.List;

/** Creates a set (after importing / creating new). kind: flashcard (default) | quiz, fixed after creation. */
public record CreateSetRequest(String name, String kind, List<QuestionRequest> questions) {
}
