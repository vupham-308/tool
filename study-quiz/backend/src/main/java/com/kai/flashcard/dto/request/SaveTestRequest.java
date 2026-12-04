package com.kai.flashcard.dto.request;

import java.time.Instant;
import java.util.List;

import com.fasterxml.jackson.databind.JsonNode;

/**
 * Saving a test being done (every few seconds from the browser) and handing it in.
 * currentIndex: question on screen. durationMs: time spent so far (the server keeps the largest value it got).
 * answers: only the changed ones are needed while saving; all of them when handing in.
 */
public record SaveTestRequest(Integer currentIndex, Long durationMs, List<Answer> answers) {

    /**
     * answer: see TestAnswer (null / empty = blank). correct: only read for "written" when handing in (graded in the
     * browser, which accepts near matches); the other types are graded by the server.
     */
    public record Answer(Integer position, JsonNode answer, Boolean correct, Instant answeredAt) {
    }
}
