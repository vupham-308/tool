package com.kai.flashcard.controller;

import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.request.ParseRequest;
import com.kai.flashcard.dto.response.ParseResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.CardParser;

/**
 * Import for Study quiz: users copy and paste the content themselves (no file upload).
 * Splits it into a card list for the user to review before creating a set. Stores nothing.
 */
@RestController
@RequestMapping("/api/flashcards")
public class FlashcardImportController {

    private static final int MAX_TEXT_CHARS = 2_000_000;

    @PostMapping(value = "/parse", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ParseResponse parse(@RequestBody ParseRequest req) {
        String text = req == null ? null : req.text();
        if (text == null || text.isBlank()) throw new ApiException(HttpStatus.BAD_REQUEST, "Please paste some content first.");
        if (text.length() > MAX_TEXT_CHARS) throw new ApiException(HttpStatus.BAD_REQUEST, "The content is too long.");
        return CardParser.parseText(text, CardParser.Separator.of(req.sep()));
    }
}
