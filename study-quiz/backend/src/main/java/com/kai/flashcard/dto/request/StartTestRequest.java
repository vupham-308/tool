package com.kai.flashcard.dto.request;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * Starts a test: the browser makes the test (picks / shuffles the questions, decides each question's type) and sends
 * the list in the test's order. settings: what was chosen on the setup screen, kept as is (shown in history).
 */
public record StartTestRequest(JsonNode settings, List<Item> questions) {

    /**
     * questionId: question id (set) or item id (subset). type: choice | mc | tf | written.
     * dir: k2a / a2k (not for choice). truth: tf only, whether the answer shown is the real one.
     */
    public record Item(UUID questionId, String type, String dir, Boolean truth) {
    }
}
