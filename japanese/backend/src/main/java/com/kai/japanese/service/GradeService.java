package com.kai.japanese.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
 *   text fields: alternatives split by ／, the kanji form and the furigana reading both count; or {"any": [keywords],
 *   "show": "…"}: right when the answer contains one keyword; compared without spaces / punctuation, full-width =
 *   half-width, katakana = hiragana; null answers are not graded.
 */
@Service
public class GradeService {

    /** One field of one item after grading: right or not, and the answer to show (option, or the book's text). */
    public record Mark(boolean right, String answer) {
    }

    /** items: one entry per item (null for examples), each one Mark per field (null = not graded). */
    public record Result(int ok, int all, List<List<Mark>> items) {
    }

    static final Pattern FURI = Pattern.compile("\\{([^|{}]+)\\|([^{}]+)\\}");
    private static final Pattern DROP = Pattern.compile("(?U)[\\s。、，．,.!?！？「」『』()（）・…~〜]");

    private final AnswerKeyRepository keys;
    private final ObjectMapper json;

    public GradeService(AnswerKeyRepository keys, ObjectMapper json) {
        this.keys = keys;
        this.json = json;
    }

    /** Empty when the exercise has no answers on the server (not imported yet). */
    @Transactional(readOnly = true)
    public Optional<Result> grade(String course, String lesson, int section, JsonNode picks) {
        return keys.findById(new AnswerKey.Key(course, lesson, section)).map((k) -> grade(parse(k.getItems()), picks));
    }

    /** Like {@link #grade(String, String, int, JsonNode)}, 404 when there is nothing to grade with. */
    public Result gradeOrFail(String course, String lesson, int section, JsonNode picks) {
        return grade(course, lesson, section, picks)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "This exercise has no answers on the server yet."));
    }

    Result grade(JsonNode items, JsonNode picks) {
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
                JsonNode v = at(pick, f);
                String value = v == null || v.isNull() || v.isContainerNode() ? "" : v.asText();
                boolean right = text.path(f).asBoolean(false) ? textRight(a, value) : a.isTextual() && a.asText().equals(value);
                all++;
                if (right) ok++;
                marks.add(new Mark(right, a.isObject() ? a.path("show").asText("") : a.asText()));
            }
            out.add(Collections.unmodifiableList(marks));
        }
        return new Result(ok, all, out);
    }

    // ---------- text answers ----------

    static boolean textRight(JsonNode answer, String value) {
        String v = norm(value);
        if (v.isEmpty()) return false;
        if (answer.isObject()) {
            for (JsonNode k : answer.path("any")) {
                for (String form : forms(k.asText())) {
                    if (!form.isEmpty() && v.contains(form)) return true;
                }
            }
            return false;
        }
        for (String alt : answer.asText().split("／")) {
            for (String form : forms(alt)) {
                if (form.equals(v)) return true;
            }
        }
        return false;
    }

    /** The kanji form and the reading form of a text with {漢字|かな} marks. */
    static String[] forms(String t) {
        return new String[] {norm(replace(t, 1)), norm(replace(t, 2))};
    }

    private static String replace(String t, int group) {
        Matcher m = FURI.matcher(t);
        StringBuilder sb = new StringBuilder();
        while (m.find()) m.appendReplacement(sb, Matcher.quoteReplacement(m.group(group)));
        m.appendTail(sb);
        return sb.toString();
    }

    /** Compare-friendly: full-width → half-width (NFKC), lower case, katakana → hiragana, no spaces / punctuation. */
    static String norm(String s) {
        String n = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT);
        StringBuilder sb = new StringBuilder(n.length());
        for (int i = 0; i < n.length(); i++) {
            char c = n.charAt(i);
            sb.append(c >= 'ァ' && c <= 'ヶ' ? (char) (c - 0x60) : c);
        }
        return DROP.matcher(sb).replaceAll("");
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
