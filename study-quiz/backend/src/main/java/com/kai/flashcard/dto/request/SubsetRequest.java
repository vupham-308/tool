package com.kai.flashcard.dto.request;

import java.util.List;
import java.util.UUID;

/** Create / change a subset: its name and the parent's question ids, in order. */
public record SubsetRequest(String name, List<UUID> questionIds) {
}
