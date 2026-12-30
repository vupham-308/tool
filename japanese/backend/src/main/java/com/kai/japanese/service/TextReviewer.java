package com.kai.japanese.service;

import java.util.List;
import java.util.Map;

public interface TextReviewer {
    record Review(String status, String message, String suggestion, int start, int end) {}
    Review review(String reference, String typed, String profile);

    record Context(String instruction, String prompt, List<String> turns, String referent) {
        static final Context EMPTY = new Context("", "", List.of(), "UNSPECIFIED");
    }

    default Review review(String reference, String typed, String profile, Context context) {
        return review(reference,typed,profile);
    }

    default boolean supportsContext() { return false; }

    default Map<Integer, Review> reviewParticles(List<String> parts, Map<Integer, String> references, List<String> typed) {
        return Map.of();
    }
}
