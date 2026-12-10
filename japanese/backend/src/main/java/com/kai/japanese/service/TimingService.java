package com.kai.japanese.service;

import java.time.Clock;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.model.Timing;
import com.kai.japanese.repository.TimingRepository;

/**
 * Script line times (see {@link Timing}). Everyone signed in reads them; only admins save (checked in SecurityConfig).
 */
@Service
public class TimingService {

    static final Pattern ID = ProgressService.ID;
    static final int MAX_SECTION = ProgressService.MAX_SECTION;
    static final int MAX_LINE = 999;
    /** Longer than any track of the book (the longest is under 5 minutes). */
    static final double MAX_SECONDS = 3600;

    /** lines: {"<line index>": [start, end]} (seconds); at: epoch ms of the last save. */
    public record TimingView(int section, Map<Integer, double[]> lines, long at) {
    }

    public record SaveRequest(Map<String, List<Double>> lines) {
    }

    private final TimingRepository timings;
    private final ObjectMapper json;
    private final Clock clock;

    public TimingService(TimingRepository timings, ObjectMapper json, Clock clock) {
        this.timings = timings;
        this.json = json;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<TimingView> list(String course, String lesson) {
        check(course, lesson, 1);
        return timings.findByCourseAndLessonOrderBySectionAsc(course, lesson).stream().map(this::view).toList();
    }

    /** Replaces the times of one exercise with the lines given (every timed line of its script). */
    @Transactional
    public TimingView save(UUID admin, String course, String lesson, int section, SaveRequest req) {
        check(course, lesson, section);
        if (req == null || req.lines() == null) throw bad("No line times given.");
        Map<Integer, double[]> lines = new TreeMap<>();
        for (Map.Entry<String, List<Double>> e : req.lines().entrySet()) {
            int i;
            try {
                i = Integer.parseInt(e.getKey());
            } catch (NumberFormatException ex) {
                throw bad("Invalid line number.");
            }
            List<Double> v = e.getValue();
            if (i < 0 || i > MAX_LINE) throw bad("Invalid line number.");
            if (v == null || v.size() != 2 || v.get(0) == null || v.get(1) == null) throw bad("Each line needs [start, end].");
            double start = round(v.get(0));
            double end = round(v.get(1));
            if (!(start >= 0 && end > start && end <= MAX_SECONDS)) throw bad("Line " + i + ": the end must come after the start.");
            lines.put(i, new double[] {start, end});
        }
        if (lines.isEmpty()) throw bad("No line times given.");
        Timing.Key key = new Timing.Key(course, lesson, section);
        Timing t = timings.findById(key).orElseGet(() -> new Timing(course, lesson, section));
        try {
            t.update(json.writeValueAsString(lines), admin, clock.instant());
        } catch (JsonProcessingException ex) {
            throw new IllegalStateException(ex);
        }
        return view(timings.save(t));
    }

    private TimingView view(Timing t) {
        Map<Integer, double[]> lines = new TreeMap<>();
        try {
            JsonNode node = json.readTree(t.getLines());
            for (Iterator<Map.Entry<String, JsonNode>> it = node.fields(); it.hasNext(); ) {
                Map.Entry<String, JsonNode> e = it.next();
                lines.put(Integer.parseInt(e.getKey()), new double[] {e.getValue().get(0).asDouble(), e.getValue().get(1).asDouble()});
            }
        } catch (JsonProcessingException | RuntimeException ex) {
            // a broken row: the lines stay untimed
        }
        return new TimingView(t.getSection(), lines, t.getUpdatedAt().toEpochMilli());
    }

    /** To the millisecond, like the times in lesson.json. */
    private static double round(double s) {
        return Math.round(s * 1000) / 1000.0;
    }

    private static void check(String course, String lesson, int section) {
        if (course == null || !ID.matcher(course).matches() || lesson == null || !ID.matcher(lesson).matches()
                || section < 1 || section > MAX_SECTION) {
            throw bad("Invalid exercise.");
        }
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
