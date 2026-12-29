package com.kai.japanese.service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.model.AnswerKey;
import com.kai.japanese.repository.AnswerKeyRepository;

/**
 * Grades an exercise against its answers ({@link AnswerKey}), the same rules the dev page uses in
 * hub/frontend/src/japanese/answers.js (keep the two in step):
 *   option fields: the option picked must be the answer ("b", "③", "○");
 *   text fields: show the book's answer for comparison without awarding points.
 */
@Service
public class GradeService {

    /** A null right value indicates a reference answer for a typed response. */
    public record Mark(Boolean right, String answer,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
            TextReviewer.Review review) {
    }

    /** items: one entry per item (null for examples), each one Mark per field (null = not graded). */
    public record Result(int ok, int all, List<List<Mark>> items) {
    }

    private final AnswerKeyRepository keys;
    private final ObjectMapper json;

    private final Optional<TextReviewer> reviewer;

    public GradeService(AnswerKeyRepository keys, ObjectMapper json, Optional<TextReviewer> reviewer) {
        this.reviewer = reviewer;
        this.keys = keys;
        this.json = json;
    }

    /** Empty when the exercise has no answers on the server (not imported yet). */
    @Transactional(readOnly = true)
    public Optional<Result> grade(String course, String lesson, int section, JsonNode picks) {
        return keys.findById(new AnswerKey.Key(course, lesson, section)).map((k) -> grade(parse(k.getItems()), picks, null));
    }

    /** Like {@link #grade(String, String, int, JsonNode)}, 404 when there is nothing to grade with. */
    public Result gradeOrFail(String course, String lesson, int section, JsonNode picks) {
        String profile = "honsatsu".equals(course) ? lesson + ":" + section : null;
        return keys.findById(new AnswerKey.Key(course, lesson, section))
                .map(k -> grade(parse(k.getItems()), picks, profile))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "This exercise has no answers on the server yet."));
    }

    private Result grade(JsonNode items, JsonNode picks, String profile) {
        int ok = 0;
        int all = 0;
        List<List<Mark>> out = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            JsonNode it = items.get(i);
            if (it == null || it.isNull()) {
                out.add(null);
                continue;
            }
            JsonNode answers = it.path("answer");
            JsonNode text = it.path("text");
            JsonNode pick = at(picks, i);
            List<Mark> marks = new ArrayList<>();
            for (int f = 0; f < answers.size(); f++) {
                JsonNode a = answers.get(f);
                if (a == null || a.isNull()) {
                    marks.add(null);
                    continue;
                }
                if (text.path(f).asBoolean(false)) {
                    String reference = a.isObject() ? a.path("show").asText("") : a.asText();
                    JsonNode typed = at(pick, f);
                    TextReviewer.Review review = null;
                    if (profile != null && typed != null && typed.isTextual() && !typed.asText().isBlank()) {
                        review = reviewer.map(engine -> engine.review(reference, typed.asText(), profile)).orElse(null);
                    }
                    marks.add(new Mark(null, reference, review));
                    continue;
                }
                JsonNode v = at(pick, f);
                String value = v == null || v.isNull() || v.isContainerNode() ? "" : v.asText();
                boolean right = a.isTextual() && a.asText().equals(value);
                all++;
                if (right) ok++;
                marks.add(new Mark(right, a.asText(), null));
            }
            out.add(Collections.unmodifiableList(marks));
        }
        return new Result(ok, all, out);
    }

    // ---------- helpers ----------

    /** picks are {"<item>": {"<field>": value}} (arrays accepted too). */
    private static JsonNode at(JsonNode node, int i) {
        if (node == null) return null;
        if (node.isObject()) return node.get(String.valueOf(i));
        if (node.isArray()) return node.get(i);
        return null;
    }

    private JsonNode parse(String s) {
        try {
            JsonNode n = json.readTree(s);
            return n != null && n.isArray() ? n : json.createArrayNode();
        } catch (JsonProcessingException e) {
            return json.createArrayNode();
        }
    }
}
