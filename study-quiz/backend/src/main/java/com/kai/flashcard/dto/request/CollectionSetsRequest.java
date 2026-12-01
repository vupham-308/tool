package com.kai.flashcard.dto.request;

import java.util.List;
import java.util.UUID;

/** The whole, ordered list of sets in a group (replaces the previous list). */
public record CollectionSetsRequest(List<UUID> setIds) {
}
