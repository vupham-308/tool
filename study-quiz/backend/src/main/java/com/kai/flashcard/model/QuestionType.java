package com.kai.flashcard.model;

/** Question type. Adding a type: add a value here + a validation branch in QuestionRules. */
public enum QuestionType {
    /** Flashcard: prompt = Key, content.answer = answer. Progress = the user presses "Known" themselves. */
    FLASHCARD,
    /** Multiple choice: content.options (2..maxOptions), content.correct (>= 1 id), content.multi. Graded by the server. */
    CHOICE
}
