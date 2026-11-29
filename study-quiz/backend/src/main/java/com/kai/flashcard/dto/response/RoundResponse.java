package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.flashcard.model.ProgressRound;

/** Summary of a finished study round (at progress reset). */
public record RoundResponse(UUID id, int roundNo, Instant startedAt, Instant resetAt, int totalQuestions,
                            int answeredCount, int correctCount) {

    public static RoundResponse from(ProgressRound r) {
        return new RoundResponse(r.getId(), r.getRoundNo(), r.getStartedAt(), r.getResetAt(), r.getTotalQuestions(),
                r.getAnsweredCount(), r.getCorrectCount());
    }
}
