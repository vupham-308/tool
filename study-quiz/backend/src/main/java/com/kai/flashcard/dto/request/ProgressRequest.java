package com.kai.flashcard.dto.request;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonProperty;

/**
 * One entry in a batched progress send.
 * CHOICE: send selected (the server grades it, isCorrect is ignored). FLASHCARD: send isCorrect (Known / Not yet).
 * answeredAt: when the user answered (client), so a newer answer wins over an older one sent late / from several devices.
 */
public record ProgressRequest(UUID questionId, List<String> selected,
                              @JsonProperty("isCorrect") Boolean isCorrect, Instant answeredAt) {
}
