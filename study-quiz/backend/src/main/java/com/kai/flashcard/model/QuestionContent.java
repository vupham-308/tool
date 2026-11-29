package com.kai.flashcard.model;

import java.util.List;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * Type-specific part of a question, stored in a JSON column (jsonb on PostgreSQL).
 * <ul>
 *   <li>FLASHCARD: answer</li>
 *   <li>CHOICE: options, correct (ids of the correct options), multi (shown as multi-select)</li>
 *   <li>Common: explain (explanation, optional)</li>
 * </ul>
 * Options have stable ids, so editing / inserting / removing options does not shift saved progress.
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record QuestionContent(String answer, List<Option> options, List<String> correct, Boolean multi,
                              String explain) {

    public record Option(String id, String text) {
    }
}
