package com.kai.flashcard.dto.response;

/**
 * Statistics for ADMIN: counts only, no set names / question content / anyone's progress
 * (each person's data is visible only to that person).
 */
public record AdminStatsResponse(
        long sets,
        long questions,
        long flashcards,
        long choiceQuestions,
        long owners,
        long learners,
        long shares,
        long openedShares,
        long progressEntries,
        long finishedRounds) {
}
