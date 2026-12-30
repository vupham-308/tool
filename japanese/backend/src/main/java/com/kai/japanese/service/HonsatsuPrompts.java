package com.kai.japanese.service;

import java.io.IOException;
import java.util.Arrays;
import java.util.List;
import java.util.regex.Pattern;

import org.springframework.stereotype.Component;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.storage.LessonObjects;

@Component
final class HonsatsuPrompts {
    private static final Pattern LESSON = Pattern.compile("2[6-9]|[34][0-9]|50");
    private static final Pattern GAP = Pattern.compile("（[\\s\\p{Z}]*）|\\([\\s\\p{Z}]*\\)");

    private final LessonObjects objects;
    private final ObjectMapper json;

    HonsatsuPrompts(LessonObjects objects, ObjectMapper json) {
        this.objects = objects;
        this.json = json;
    }

    JsonNode load(String lesson, int section) {
        if (!LESSON.matcher(lesson).matches()) return null;
        try {
            JsonNode book = readLesson(lesson);
            if (book == null || !lesson.equals(book.path("id").asText())) return null;
            for (JsonNode unit : book.path("sections")) {
                if (unit.path("no").asInt(-1) == section && !unit.hasNonNull("course")) return unit;
            }
        } catch (ApiException | IOException e) {
            // Reference-only checking still works when prompt storage is unavailable.
            return null;
        }
        return null;
    }

    private JsonNode readLesson(String lesson) throws IOException {
        var source = objects.read(LibraryService.PREFIX + "honsatsu/" + lesson + "/lesson.json");
        return source == null ? null : json.readTree(source.body());
    }

    TextReviewer.Context context(JsonNode unit, int row, int field) {
        if (unit == null) return TextReviewer.Context.EMPTY;
        var item = unit.path("items").path(row);
        var fields = item.has("fields") ? item.path("fields") : unit.path("fields");
        var turns = new java.util.ArrayList<String>();
        for (var turn : item.path("turns")) {
            if (!turn.isTextual() || turn.asText().length()>1024 || turns.size()>=12) return TextReviewer.Context.EMPTY;
            turns.add(turn.asText());
        }
        String instruction = fields.path(field).path("label").asText("") + " " + unit.path("instructionJa").asText("");
        String prompt = item.path("prompt").asText("");
        if (instruction.length()>1024 || prompt.length()>2048) return TextReviewer.Context.EMPTY;
        return new TextReviewer.Context(instruction,prompt,List.copyOf(turns),item.path("referent").asText("UNSPECIFIED"));
    }

    List<String> parts(JsonNode prompts, int row, int fields) {
        JsonNode item = prompts.path("items").path(row);
        String prompt = item.path("prompt").asText("");
        if (prompt.isBlank() || prompt.length() > 2048) return List.of();
        String[] parts = GAP.split(prompt, -1);
        return parts.length == fields + 1 ? Arrays.asList(parts) : List.of();
    }
}
