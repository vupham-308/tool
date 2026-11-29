package com.kai.flashcard.dto.request;

/** Text the user pasted, to split into cards. sep: auto | dash | tab | colon | equals | semicolon. */
public record ParseRequest(String text, String sep) {
}
