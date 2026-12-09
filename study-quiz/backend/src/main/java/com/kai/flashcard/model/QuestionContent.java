package com.kai.flashcard.model;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Type-specific part of a question, stored in a JSON column (jsonb on PostgreSQL).
 * <ul>
 *   <li>FLASHCARD: answer</li>
 *   <li>CHOICE: options, correct (ids of the correct options), multi (shown as multi-select)</li>
 *   <li>Common, optional: explain (why the answer is right), theory (background to read before / after answering),
 *       image (a picture shown with the question: "https://..." link or "img:&lt;uuid&gt;" uploaded to /api/images)</li>
 * </ul>
 * Options have stable ids, so editing / inserting / removing options does not shift saved progress.
 * Rows saved before "theory" existed simply have no such key (read as null).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record QuestionContent(String answer, List<Option> options, List<String> correct, Boolean multi,
                              String explain, String theory, String image) {

    /** Without image. */
    public QuestionContent(String answer, List<Option> options, List<String> correct, Boolean multi, String explain,
                           String theory) {
        this(answer, options, correct, multi, explain, theory, null);
    }

    /** Without theory and image. */
    public QuestionContent(String answer, List<Option> options, List<String> correct, Boolean multi, String explain) {
        this(answer, options, correct, multi, explain, null, null);
    }

    public record Option(String id, String text) {
    }
}
