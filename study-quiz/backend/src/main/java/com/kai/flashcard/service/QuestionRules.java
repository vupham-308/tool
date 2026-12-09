package com.kai.flashcard.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;

import com.kai.flashcard.dto.request.QuestionRequest;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionContent;
import com.kai.flashcard.model.QuestionType;

/** Validates + normalizes questions, grades answers. No Spring / DB dependency so it can be tested alone. */
public final class QuestionRules {

    public static final int MAX_NAME = 200;
    public static final int MAX_PROMPT = 2000;
    public static final int MAX_ANSWER = 2000;
    public static final int MAX_EXPLAIN = 2000;
    public static final int MAX_THEORY = 10000;
    public static final int MAX_OPTION_TEXT = 500;
    public static final int MIN_OPTIONS = 2;
    public static final int MAX_IMAGE = 2000;
    /** Prefix of an uploaded image (see ImageService): "img:" + uuid. */
    public static final String IMAGE_PREFIX = "img:";

    private static final Pattern OPTION_ID = Pattern.compile("^[A-Za-z0-9_-]{1,20}$");
    private static final Pattern UPLOADED_IMAGE = Pattern.compile(
            "^img:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    /** An https link without spaces, quotes or angle brackets (it ends up in an img src). */
    private static final Pattern IMAGE_LINK = Pattern.compile("^https://[^\\s\"'<>`]+$", Pattern.CASE_INSENSITIVE);

    /** A normalized question, ready to save. */
    public record Normalized(QuestionType type, String prompt, QuestionContent content) {
    }

    private QuestionRules() {
    }

    public static String setName(String name) {
        String n = clean(name);
        if (n == null) throw bad("Set name is required.");
        if (n.length() > MAX_NAME) throw bad("Set name must be at most " + MAX_NAME + " characters.");
        return n;
    }

    /** index: position in the set (0..), used for errors like "Câu 3: ..." (Question 3). */
    public static Normalized normalize(QuestionRequest in, int index, int maxOptions) {
        String at = "Question " + (index + 1) + ": ";
        if (in == null) throw bad(at + "empty data.");
        if (in.type() == null) throw bad(at + "question type is required.");

        String image = image(in.image(), at);
        String prompt = clean(in.prompt());
        if (prompt == null && image == null) {
            throw bad(at + (in.type() == QuestionType.FLASHCARD ? "Key is required." : "question text is required."));
        }
        if (prompt == null) prompt = "";   // picture-only question
        if (prompt.length() > MAX_PROMPT) throw bad(at + "question must be at most " + MAX_PROMPT + " characters.");
        String explain = clean(in.explain());
        if (explain != null && explain.length() > MAX_EXPLAIN) throw bad(at + "explanation must be at most " + MAX_EXPLAIN + " characters.");
        String theory = clean(in.theory());
        if (theory != null && theory.length() > MAX_THEORY) throw bad(at + "theory must be at most " + MAX_THEORY + " characters.");

        return switch (in.type()) {
            case FLASHCARD -> {
                String answer = clean(in.answer());
                if (answer == null) throw bad(at + "answer is required.");
                if (answer.length() > MAX_ANSWER) throw bad(at + "answer must be at most " + MAX_ANSWER + " characters.");
                yield new Normalized(QuestionType.FLASHCARD, prompt, new QuestionContent(answer, null, null, null, explain, theory, image));
            }
            case CHOICE -> new Normalized(QuestionType.CHOICE, prompt, choice(in, at, maxOptions, explain, theory, image));
        };
    }

    private static QuestionContent choice(QuestionRequest in, String at, int maxOptions, String explain, String theory,
                                          String image) {
        List<QuestionContent.Option> raw = in.options() == null ? List.of() : in.options();
        if (raw.size() < MIN_OPTIONS) throw bad(at + "needs at least " + MIN_OPTIONS + " options.");
        if (raw.size() > maxOptions) throw bad(at + "allows at most " + maxOptions + " options.");

        List<QuestionContent.Option> options = new ArrayList<>(raw.size());
        Set<String> ids = new HashSet<>();
        Set<String> texts = new HashSet<>();
        for (QuestionContent.Option o : raw) {
            if (o == null || o.id() == null || !OPTION_ID.matcher(o.id()).matches()) {
                throw bad(at + "option ids may only contain letters, digits, '-' and '_' (max 20 characters).");
            }
            if (!ids.add(o.id())) throw bad(at + "duplicate option id \"" + o.id() + "\".");
            String text = clean(o.text());
            if (text == null) throw bad(at + "an option is empty.");
            if (text.length() > MAX_OPTION_TEXT) throw bad(at + "each option must be at most " + MAX_OPTION_TEXT + " characters.");
            if (!texts.add(norm(text))) throw bad(at + "duplicate option \"" + text + "\".");
            options.add(new QuestionContent.Option(o.id(), text));
        }

        Set<String> picked = new LinkedHashSet<>(in.correct() == null ? List.of() : in.correct());
        if (picked.isEmpty()) throw bad(at + "at least one correct option is required.");
        if (!ids.containsAll(picked)) throw bad(at + "correct answers must be among the options.");
        boolean multi = Boolean.TRUE.equals(in.multi());
        if (!multi && picked.size() > 1) throw bad(at + "enable multiple choice (multi) to allow more than one correct option.");

        // Keep correct answers in option order for stable comparison / display
        List<String> correct = options.stream().map(QuestionContent.Option::id).filter(picked::contains).toList();
        return new QuestionContent(null, List.copyOf(options), correct, multi, explain, theory, image);
    }

    /**
     * The question's picture: null (none), "img:&lt;uuid&gt;" (uploaded, lowercase uuid) or an https link.
     * http:, data:, javascript: and anything else are refused.
     */
    static String image(String raw, String at) {
        String s = clean(raw);
        if (s == null) return null;
        if (s.length() > MAX_IMAGE) throw bad(at + "image link must be at most " + MAX_IMAGE + " characters.");
        if (s.regionMatches(true, 0, IMAGE_PREFIX, 0, IMAGE_PREFIX.length())) {
            String ref = s.toLowerCase(Locale.ROOT);
            if (UPLOADED_IMAGE.matcher(ref).matches()) return ref;
            throw bad(at + "invalid uploaded image reference.");
        }
        if (IMAGE_LINK.matcher(s).matches()) return s;
        throw bad(at + "image must be an https:// link or an uploaded image.");
    }

    /** Normalizes the user's selection (CHOICE): drops duplicates, checks ids. */
    public static List<String> selection(List<String> selected, int maxOptions) {
        if (selected == null) return List.of();
        if (selected.size() > maxOptions) throw bad("Too many options selected.");
        Set<String> out = new LinkedHashSet<>();
        for (String s : selected) {
            if (s == null || !OPTION_ID.matcher(s).matches()) throw bad("Invalid selected option id.");
            out.add(s);
        }
        return List.copyOf(out);
    }

    /** Correct when exactly all correct options are chosen and nothing extra. */
    public static boolean grade(QuestionContent content, List<String> selected) {
        if (content.correct() == null || selected == null) return false;
        return new HashSet<>(selected).equals(new HashSet<>(content.correct()));
    }

    /**
     * Changing the type, the option set or the correct answer -> old answers are meaningless, progress is deleted.
     * Only editing text (question, option text, explanation) -> progress is kept.
     */
    public static boolean answerKeyChanged(QuestionType oldType, QuestionContent oldC, QuestionType newType,
                                           QuestionContent newC) {
        if (oldType != newType) return true;
        if (newType != QuestionType.CHOICE) return false;
        return !optionIds(oldC).equals(optionIds(newC))
                || !new HashSet<>(nullToEmpty(oldC.correct())).equals(new HashSet<>(nullToEmpty(newC.correct())));
    }

    private static Set<String> optionIds(QuestionContent c) {
        Set<String> s = new HashSet<>();
        if (c.options() != null) c.options().forEach(o -> s.add(o.id()));
        return s;
    }

    private static List<String> nullToEmpty(List<String> l) {
        return l == null ? List.of() : l;
    }

    /** Trims extra spaces; empty string -> null. */
    static String clean(String s) {
        if (s == null) return null;
        String t = s.replace(' ', ' ').strip();
        return t.isEmpty() ? null : t;
    }

    /** Compares options for duplicates: NFC, lowercase, collapsed spaces. */
    static String norm(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC).toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
