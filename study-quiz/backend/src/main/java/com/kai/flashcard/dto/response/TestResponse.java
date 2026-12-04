package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.fasterxml.jackson.databind.JsonNode;
import com.kai.flashcard.model.TestAttempt;

/** Summary of a test (history list, and the head of TestDetailResponse). */
public record TestResponse(UUID id, String status, JsonNode settings, int totalQuestions, int answeredCount,
                           int correctCount, int currentIndex, long durationMs, Instant startedAt, Instant submittedAt) {

    public static TestResponse from(TestAttempt t) {
        return new TestResponse(t.getId(), t.getStatus().name(), t.getSettings(), t.getTotalQuestions(),
                t.getAnsweredCount(), t.getCorrectCount(), t.getCurrentIndex(), t.getDurationMs(), t.getStartedAt(),
                t.getSubmittedAt());
    }
}
