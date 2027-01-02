package com.kai.japanese.service;

import java.util.List;
import java.util.Map;
import java.util.ArrayList;
import java.util.regex.Pattern;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;

public interface TextReviewer {
    Pattern PARTICLE = Pattern.compile("(?:は|が|を|に|で|へ|と|の|も|から|まで|より|とか|や|か|だけ|しか|など|ほど|くらい|ぐらい|ずつ"
            + "|ばかり|でも|こそ|さえ|ので|のに|ながら|には|では|にも|とは|からは|までは|×)");

    static boolean possibleParticle(String reference, String input) {
        return java.util.Arrays.stream(reference.split("／", -1)).allMatch(p -> PARTICLE.matcher(p.strip()).matches())
                || reference.matches("\\p{IsHiragana}") && PARTICLE.matcher(input.strip()).matches();
    }

    record Review(String status, String message, String suggestion, int start, int end,
                  @JsonInclude(JsonInclude.Include.NON_EMPTY) String ruleId,
                  @JsonInclude(JsonInclude.Include.NON_EMPTY) String explanation,
                  @JsonInclude(JsonInclude.Include.NON_EMPTY) Map<String, String> evidence,
                  @JsonInclude(JsonInclude.Include.NON_EMPTY) String source) {
        public Review(String status, String message, String suggestion, int start, int end) {
            this(status, message, suggestion, start, end, "", "", Map.of(), "");
        }
    }
    Review review(String reference, String typed, String profile);

    record Context(String instruction, String prompt, List<String> turns, String referent,
                   Map<Integer, String> particleNotes) {
        static final Context EMPTY = new Context("", "", List.of(), "UNSPECIFIED", Map.of());

        static Context fromPrompt(JsonNode item, String instruction, String prompt) {
            var turns = new ArrayList<String>();
            for (var turn : item.path("turns")) {
                if (!turn.isTextual() || turn.asText().length() > 1024 || turns.size() >= 12) return EMPTY;
                turns.add(turn.asText());
            }
            if (instruction.length() > 1024 || prompt.length() > 2048) return EMPTY;
            return new Context(instruction, prompt, List.copyOf(turns), item.path("referent").asText("UNSPECIFIED"), Map.of())
                    .withParticleNotes(item.path("particleNotes"));
        }

        Context withParticleNotes(JsonNode source) {
            var notes = new java.util.LinkedHashMap<>(particleNotes);
            for (var field : source.properties()) {
                if (field.getKey().matches("[0-9]{1,2}") && field.getValue().isTextual()
                        && field.getValue().asText().length() <= 420 && !field.getValue().asText().isBlank())
                    notes.put(Integer.parseInt(field.getKey()), field.getValue().asText());
            }
            return new Context(instruction, prompt, turns, referent, Map.copyOf(notes));
        }
    }

    default Review review(String reference, String typed, String profile, Context context) {
        return review(reference,typed,profile);
    }

    default boolean supportsContext() { return false; }

    default Map<Integer, Review> reviewParticles(List<String> parts, Map<Integer, String> references, List<String> typed) {
        return Map.of();
    }

    default Map<Integer, Review> reviewParticles(List<String> parts, Map<Integer, String> references,
                                                  List<String> typed, Context context) {
        return reviewParticles(parts, references, typed);
    }
}
