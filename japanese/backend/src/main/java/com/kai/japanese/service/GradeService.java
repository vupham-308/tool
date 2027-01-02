package com.kai.japanese.service;

import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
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

    /** A null right value indicates an unscored field. The review gives the reason when available. */
    public record Mark(Boolean right, String answer,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_NULL)
            TextReviewer.Review review,
            @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_DEFAULT)
            boolean advisory) {
        public Mark(Boolean right, String answer, TextReviewer.Review review) {
            this(right, answer, review, false);
        }
    }

    /** items: one entry per item (null for examples), each one Mark per field (null = not graded). */
    public record Result(int ok, int all, List<List<Mark>> items) {
    }

    private final AnswerKeyRepository keys;
    private final ObjectMapper json;

    private final Optional<TextReviewer> reviewer;
    private final HonsatsuPrompts lessonPrompts;
    private final WorkbookGrader workbook;

    public GradeService(AnswerKeyRepository keys, ObjectMapper json, Optional<TextReviewer> reviewer,
                        HonsatsuPrompts lessonPrompts, WorkbookGrader workbook) {
        this.reviewer = reviewer;
        this.keys = keys;
        this.json = json;
        this.lessonPrompts = lessonPrompts;
        this.workbook = workbook;
    }

    public List<Mark> gradeWorkbookItem(String lesson, int section, String label, JsonNode picks) {
        return workbook.gradeItem(lesson, section, label, picks);
    }

    /** Empty when the exercise has no answers on the server (not imported yet). */
    @Transactional(readOnly = true)
    public Optional<Result> grade(String course, String lesson, int section, JsonNode picks) {
        return keys.findById(new AnswerKey.Key(course, lesson, section)).map((k) -> grade(parse(k.getItems()), picks, null, null));
    }

    /** Like {@link #grade(String, String, int, JsonNode)}, 404 when there is nothing to grade with. */
    public Result gradeOrFail(String course, String lesson, int section, JsonNode picks) {
        if ("bunkei".equals(course)) return workbook.grade(lesson, section, picks);
        String profile = "honsatsu".equals(course) ? lesson + ":" + section : null;
        return keys.findById(new AnswerKey.Key(course, lesson, section))
                .map(k -> {
                    var items = parse(k.getItems());
                    var prompts = profile != null && reviewer.map(TextReviewer::supportsContext).orElse(false)
                            && hasTextPicks(items, picks) ? lessonPrompts.load(lesson, section) : null;
                    return grade(items, picks, profile, prompts);
                })
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "This exercise has no answers on the server yet."));
    }

    private Result grade(JsonNode items, JsonNode picks, String profile, JsonNode prompts) {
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
            Map<Integer, TextReviewer.Review> particleReviews = reviewParticles(prompts, i, it, pick);
            List<Mark> marks = new ArrayList<>();
            for (int f = 0; f < answers.size(); f++) {
                JsonNode a = answers.get(f);
                if (a == null || a.isNull()) {
                    marks.add(null);
                    continue;
                }
                if (text.path(f).asBoolean(false)) {
                    String reference = referenceOf(a);
                    JsonNode typed = at(pick, f);
                    TextReviewer.Review review = particleReviews.get(f);
                    if (review == null && profile != null && typed != null && typed.isTextual() && !typed.asText().isBlank()) {
                        var context = lessonPrompts.context(prompts, i, f);
                        review = reviewer.map(engine -> engine.review(reference, typed.asText(), profile, context)).orElse(null);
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

    private Map<Integer, TextReviewer.Review> reviewParticles(JsonNode prompts, int row, JsonNode item, JsonNode pick) {
        if (prompts == null) return Map.of();
        var answers = item.path("answer");
        var parts = lessonPrompts.parts(prompts, row, answers.size());
        if (parts.isEmpty()) return Map.of();
        var references = particleReferences(item, pick);
        if (references.isEmpty()) return Map.of();
        var typed = new ArrayList<String>();
        for (int f = 0; f < answers.size(); f++) {
            // An option ID is not the text shown in its blank, so skip mixed option rows.
            if (!item.path("text").path(f).asBoolean(false)) return Map.of();
            JsonNode value = at(pick, f);
            typed.add(value != null && value.isTextual() ? value.asText() : "");
        }
        var context = lessonPrompts.context(prompts, row, references.keySet().iterator().next())
                .withParticleNotes(item.path("particleNotes"));
        return reviewer.map(engine -> engine.reviewParticles(parts, references, typed, context)).orElse(Map.of());
    }

    private static boolean hasTextPicks(JsonNode items, JsonNode picks) {
        for (int row = 0; row < items.size(); row++) {
            var values = at(picks, row);
            if (values == null) continue;
            var flags = items.path(row).path("text");
            for (int field=0; field<flags.size(); field++) {
                if (!flags.path(field).asBoolean()) continue;
                var typed = at(values, field);
                if (typed != null && typed.isTextual() && !typed.asText().isBlank()) return true;
            }
        }
        return false;
    }

    private static Map<Integer, String> particleReferences(JsonNode item, JsonNode picks) {
        var references = new LinkedHashMap<Integer, String>();
        var answers = item.path("answer");
        for (int f = 0; f < answers.size(); f++) {
            if (!item.path("text").path(f).asBoolean(false)) continue;
            String reference = referenceOf(answers.get(f)).replaceAll("[\\s\\p{Z}]+", "");
            JsonNode pick = at(picks, f);
            if (TextReviewer.possibleParticle(reference, pick == null ? "" : pick.asText()))
                references.put(f, reference);
        }
        return references;
    }

    private static String referenceOf(JsonNode answer) {
        return answer.isObject() ? answer.path("show").asText("") : answer.asText("");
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
