package com.kai.flashcard.dto.response;

import java.util.List;

/** One set for the admin: summary + its questions (with answers). No one's progress, no share list. */
public record AdminSetDetail(AdminSetResponse set, List<QuestionResponse> questions) {
}
