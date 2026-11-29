package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.annotation.JsonProperty;

import com.kai.flashcard.model.ProgressHistory;
import com.kai.flashcard.model.QuestionProgress;

/** Latest answer to a question. selected: CHOICE only. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ProgressResponse(List<String> selected, @JsonProperty("isCorrect") boolean isCorrect,
                               Instant answeredAt) {

    public static ProgressResponse from(QuestionProgress p) {
        return new ProgressResponse(p.getSelected(), p.isCorrect(), p.getAnsweredAt());
    }

    public static ProgressResponse from(ProgressHistory h) {
        return new ProgressResponse(h.getSelected(), h.isCorrect(), h.getAnsweredAt());
    }
}
