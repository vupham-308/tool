package com.kai.flashcard.dto.response;

import java.util.List;
import java.util.UUID;

import com.fasterxml.jackson.annotation.JsonInclude;

import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionContent;
import com.kai.flashcard.model.QuestionType;

/** A returned question (with the correct answer). Fields not used by the question type are left out of the JSON. */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record QuestionResponse(UUID id, QuestionType type, String prompt, String answer,
                               List<QuestionContent.Option> options, List<String> correct, Boolean multi,
                               String explain, String theory, String image) {

    public static QuestionResponse from(Question q) {
        QuestionContent c = q.getContent();
        return new QuestionResponse(q.getId(), q.getType(), q.getPrompt(), c.answer(), c.options(), c.correct(),
                c.multi(), c.explain(), c.theory(), c.image());
    }

    /** The same question under another id (a subset shows the parent's questions under its own item ids). */
    public QuestionResponse withId(UUID newId) {
        return new QuestionResponse(newId, type, prompt, answer, options, correct, multi, explain, theory, image);
    }
}
