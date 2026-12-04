package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;
import com.kai.flashcard.model.TestAnswer;

/** A test with its questions in the test's order (to go on with it, or to look at it again in history). */
public record TestDetailResponse(TestResponse test, List<Answer> answers) {

    /** correct: null until handed in. */
    public record Answer(int position, UUID questionId, String type, String dir, Boolean truth, JsonNode answer,
                         @JsonProperty("isCorrect") Boolean correct, Instant answeredAt) {

        public static Answer from(TestAnswer a) {
            return new Answer(a.getPosition(), a.getQuestionId(), a.getType(), a.getDir(), a.getTruth(), a.getAnswer(),
                    a.getCorrect(), a.getAnsweredAt());
        }
    }
}
