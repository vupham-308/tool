package com.kai.flashcard.dto.request;

import java.util.List;
import java.util.UUID;

import com.kai.flashcard.model.QuestionContent;
import com.kai.flashcard.model.QuestionType;

/**
 * One question sent when creating / editing a set.
 * id: empty = new question; id of an existing question = edit it (progress kept unless the correct answer changes).
 * explain / theory: optional explanation and background theory, any type.
 * image: optional picture shown with the question ("https://..." or "img:<uuid>"); with an image the prompt may be empty.
 * FLASHCARD uses answer; CHOICE uses options (ids chosen by the client, e.g. "o1"), correct, multi.
 */
public record QuestionRequest(UUID id, QuestionType type, String prompt, String answer,
                              List<QuestionContent.Option> options, List<String> correct, Boolean multi,
                              String explain, String theory, String image) {

    /** Without image. */
    public QuestionRequest(UUID id, QuestionType type, String prompt, String answer,
                           List<QuestionContent.Option> options, List<String> correct, Boolean multi, String explain,
                           String theory) {
        this(id, type, prompt, answer, options, correct, multi, explain, theory, null);
    }

    /** Without theory and image. */
    public QuestionRequest(UUID id, QuestionType type, String prompt, String answer,
                           List<QuestionContent.Option> options, List<String> correct, Boolean multi, String explain) {
        this(id, type, prompt, answer, options, correct, multi, explain, null, null);
    }
}
