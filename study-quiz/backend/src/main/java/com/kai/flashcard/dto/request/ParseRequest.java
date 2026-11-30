package com.kai.flashcard.dto.request;

/**
 * Text the user pasted, to split into cards. sep: auto | dash | tab | colon | equals | semicolon | custom.
 * custom: the separator the user typed (used when sep = custom), e.g. "|" or "=>".
 */
public record ParseRequest(String text, String sep, String custom) {
}
