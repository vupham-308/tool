package com.kai.japanese.service;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.config.AppProperties;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.model.Answer;
import com.kai.japanese.model.Attempt;
import com.kai.japanese.repository.AnswerRepository;
import com.kai.japanese.repository.AttemptRepository;
import com.kai.japanese.util.UuidV8;

/**
 * Each user's own progress: the answers of every exercise (one row each, newest save wins) and the history of checks.
 * Grading happens here (GradeService): a checked save gets the server's score, not the one the browser sends
 * (the browser's is kept only for an exercise with no answers on the server yet).
 */
@Service
public class ProgressService {

    /** course and lesson ids: e.g. "choukai", "26". */
    static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,40}");
    static final int MAX_SECTION = 99;
    static final int MAX_SCORE = 1000;

    /** The answers of one exercise as the UI keeps them. at: epoch milliseconds of the last change. */
    public record AnswerView(String lesson, int section, JsonNode picks, boolean checked, Integer ok, Integer all, long at) {
    }

    public record AttemptView(UUID id, JsonNode picks, int ok, int all, Instant createdAt) {
    }

    /** at: when the user made the change (browser clock, epoch ms); empty = now. */
    public record SaveRequest(JsonNode picks, boolean checked, Integer ok, Integer all, Long at) {
    }

    private final AnswerRepository answers;
    private final AttemptRepository attempts;
    private final ObjectMapper json;
    private final GradeService grades;
    private final Clock clock;
    private final int maxPicksChars;
    private final int maxAttempts;

    public ProgressService(AnswerRepository answers, AttemptRepository attempts, ObjectMapper json, GradeService grades,
                           Clock clock, AppProperties props) {
        this.answers = answers;
        this.attempts = attempts;
        this.json = json;
        this.grades = grades;
        this.clock = clock;
        this.maxPicksChars = props.limits().maxPicksChars();
        this.maxAttempts = props.limits().maxAttemptsPerSection();
    }

    @Transactional(readOnly = true)
    public List<AnswerView> list(UUID user, String course) {
        checkId(course);
        return answers.findByUserIdAndCourseOrderByLessonAscSectionAsc(user, course).stream().map(this::view).toList();
    }

    /**
     * Saves the answers of one exercise. A save older than the stored one (a late request from another device / an
     * offline queue) changes nothing. Returns what is stored now.
     */
    @Transactional
    public AnswerView save(UUID user, String course, String lesson, int section, SaveRequest req) {
        checkExercise(course, lesson, section);
        if (req == null) throw bad("The request body is malformed.");
        String picks = picks(req.picks());
        Integer ok = req.ok();
        Integer all = req.all();
        if (req.checked()) {
            GradeService.Result r = grades.grade(course, lesson, section, req.picks()).orElse(null);
            if (r != null) {
                ok = r.ok();
                all = r.all();
            } else {
                checkScore(ok, all);
            }
        }
        Instant now = clock.instant();
        Instant at = req.at() == null ? now : Instant.ofEpochMilli(req.at());
        if (at.isAfter(now)) at = now;   // a fast clock on the device must not block later saves

        Answer.Key key = new Answer.Key(user, course, lesson, section);
        Answer a = answers.findById(key).orElse(null);
        if (a != null && a.getUpdatedAt().isAfter(at)) return view(a);
        if (a == null) a = new Answer(user, course, lesson, section);
        a.update(picks, req.checked(), ok, all, at);
        return view(answers.save(a));
    }

    /** The answers sent for grading, checked like a save's (exercise ids, a JSON object, not too long). */
    public JsonNode checkedPicks(String course, String lesson, int section, JsonNode picks) {
        checkExercise(course, lesson, section);
        picks(picks);
        return picks == null || picks.isNull() ? json.createObjectNode() : picks;
    }

    /** One press of "Kiểm tra", graded by the server: kept in the history (the oldest beyond the limit are deleted). */
    @Transactional
    public AttemptView addAttempt(UUID user, String course, String lesson, int section, JsonNode picksNode, int ok, int all) {
        checkExercise(course, lesson, section);
        String picks = picks(picksNode);
        checkScore(ok, all);
        Attempt saved = attempts.save(new Attempt(UuidV8.next(), user, course, lesson, section, picks,
                ok, all, clock.instant()));
        List<Attempt> kept = attempts.findByUserIdAndCourseAndLessonAndSectionOrderByIdDesc(user, course, lesson, section,
                PageRequest.of(0, maxAttempts + 50));
        if (kept.size() > maxAttempts) attempts.deleteAllInBatch(kept.subList(maxAttempts, kept.size()));
        return view(saved);
    }

    /** History of one exercise, newest first. */
    @Transactional(readOnly = true)
    public List<AttemptView> attempts(UUID user, String course, String lesson, int section) {
        checkExercise(course, lesson, section);
        return attempts.findByUserIdAndCourseAndLessonAndSectionOrderByIdDesc(user, course, lesson, section,
                PageRequest.of(0, maxAttempts)).stream().map(this::view).toList();
    }

    // ---------- helpers ----------

    private String picks(JsonNode picks) {
        if (picks == null || picks.isNull()) return "{}";
        if (!picks.isObject()) throw bad("Answers must be a JSON object.");
        String s;
        try {
            s = json.writeValueAsString(picks);
        } catch (JsonProcessingException e) {
            throw bad("Answers must be a JSON object.");
        }
        if (s.length() > maxPicksChars) throw bad("Answers are too long.");
        return s;
    }

    private JsonNode parse(String s) {
        try {
            return json.readTree(s);
        } catch (JsonProcessingException e) {
            return json.createObjectNode();
        }
    }

    private static void checkScore(Integer ok, Integer all) {
        if (ok == null || all == null || ok < 0 || all < 0 || all > MAX_SCORE || ok > all) throw bad("Invalid score.");
    }

    private static void checkExercise(String course, String lesson, int section) {
        checkId(course);
        checkId(lesson);
        if (section < 1 || section > MAX_SECTION) throw bad("Invalid exercise.");
    }

    private static void checkId(String id) {
        if (id == null || !ID.matcher(id).matches()) throw bad("Invalid exercise.");
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }

    private AnswerView view(Answer a) {
        return new AnswerView(a.getLesson(), a.getSection(), parse(a.getPicks()), a.isChecked(), a.getScoreOk(),
                a.getScoreAll(), a.getUpdatedAt().toEpochMilli());
    }

    private AttemptView view(Attempt a) {
        return new AttemptView(a.getId(), parse(a.getPicks()), a.getScoreOk(), a.getScoreAll(), a.getCreatedAt());
    }
}
