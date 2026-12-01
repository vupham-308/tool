package com.kai.flashcard.dto.request;

/** Creates / renames a group. kind: flashcard (default) | quiz, only used when creating. */
public record CollectionRequest(String name, String kind) {
}
