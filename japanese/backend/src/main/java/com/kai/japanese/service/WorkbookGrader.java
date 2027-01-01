package com.kai.japanese.service;

import java.io.IOException;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.service.GradeService.Mark;
import com.kai.japanese.service.GradeService.Result;
import com.kai.japanese.storage.LessonObjects;

@Service
final class WorkbookGrader {
    private static final Pattern LESSON = Pattern.compile("2[6-9]|[34][0-9]|50|r[1-4]");
    private static final Pattern GAP = Pattern.compile("〔([^〕]+)〕|（　）");
    private static final Pattern PARTICLE = Pattern.compile(
            "(?:は|が|を|に|で|へ|と|の|も|から|まで|より|とか|や|か|だけ|しか|など|ほど|くらい|ぐらい|ずつ)");
    private static final Pattern RUBY = Pattern.compile("\\{([^{}|]+)\\|[^{}|]+}");

    private final LessonObjects objects;
    private final ObjectMapper json;
    private final Optional<TextReviewer> reviewer;

    WorkbookGrader(LessonObjects objects, ObjectMapper json, Optional<TextReviewer> reviewer) {
        this.objects = objects;
        this.json = json;
        this.reviewer = reviewer;
    }

    Result grade(String lesson, int section, JsonNode picks) {
        if (!LESSON.matcher(lesson).matches()) throw new ApiException(HttpStatus.BAD_REQUEST, "Bài không hợp lệ.");
        var snapshot = objects.read(LibraryService.PREFIX + "bunkei/" + lesson + "/lesson.json");
        try {
            for (JsonNode unit : json.readTree(snapshot.body()).path("sections")) {
                if (unit.path("no").asInt() == section) return grade(unit, picks);
            }
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Không đọc được dữ liệu Sách bài tập.");
        }
        throw new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy mục trong Sách bài tập.");
    }

    Result grade(JsonNode section, JsonNode picks) {
        var solutions = new HashMap<String, String>();
        for (var row : section.path("solutions")) solutions.put(row.path("label").asText(), row.path("text").asText());
        var items = new ArrayList<List<Mark>>();
        int ok = 0;
        int all = 0;
        for (var block : section.path("blocks")) {
            for (var item : block.path("items")) {
                String label = item.path("label").asText();
                var marks = gradeItem(block, item, solutions.getOrDefault(label, ""), picks.path(label));
                for (var mark : marks) {
                    if (mark.right() == null) continue;
                    all++;
                    if (mark.right()) ok++;
                }
                items.add(marks);
            }
        }
        return new Result(ok, all, items);
    }

    private List<Mark> gradeItem(JsonNode block, JsonNode item, String reference, JsonNode picks) {
        int count = item.path("fields").asInt(1);
        String[] answers = referenceFields(reference, count);
        if (answers.length != count) return List.of(new Mark(null, reference, null));

        var choices = new ArrayList<List<String>>();
        var parts = new ArrayList<String>();
        String prompt = item.path("text").asText();
        var shared = new ArrayList<String>();
        for (var option : item.path("options")) shared.add(option.asText());
        var gaps = GAP.matcher(prompt);
        int start = 0;
        while (gaps.find()) {
            parts.add(prompt.substring(start, gaps.start()));
            start = gaps.end();
            choices.add(gaps.group(1) == null ? shared : List.of(gaps.group(1).split("、")));
        }
        parts.add(prompt.substring(start));
        if (count == 1 && block.hasNonNull("passage")) {
            String marker = "[" + item.path("label").asText() + "]";
            String passage = block.path("passage").asText();
            int gap = passage.indexOf(marker);
            if (gap >= 0) {
                var left = passage.substring(0, gap).split("[。！？\\r\\n]", -1);
                var right = passage.substring(gap + marker.length()).split("[。！？\\r\\n]", 2);
                parts = new ArrayList<>(List.of(left[left.length - 1], right[0]));
            }
        }

        var particles = new LinkedHashMap<Integer, String>();
        var typed = new ArrayList<String>();
        for (int f = 0; f < count; f++) {
            typed.add(picks.path(Integer.toString(f)).asText("").strip());
            String answer = answers[f].replaceFirst("^「+", "").strip();
            boolean hasOptions = f < choices.size() && !choices.get(f).isEmpty();
            if (!hasOptions && parts.size() == count + 1 && !block.hasNonNull("table")
                    && Arrays.stream(answer.split("／")).allMatch(p -> PARTICLE.matcher(p.strip()).matches())) {
                particles.put(f, answer);
            }
        }
        var particleReviews = Map.<Integer, TextReviewer.Review>of();
        if (particles.keySet().stream().anyMatch(f -> !typed.get(f).isBlank())) {
            var engine = reviewer.orElseThrow(WorkbookGrader::unavailable);
            particleReviews = engine.reviewParticles(parts, particles, typed);
        }

        var marks = new ArrayList<Mark>();
        for (int f = 0; f < count; f++) {
            String answer = answers[f];
            String input = typed.get(f);
            if (f < choices.size() && !choices.get(f).isEmpty()) {
                var expected = choices.get(f).stream().map(WorkbookGrader::optionText)
                        .filter(option -> Arrays.stream(answer.split("／"))
                                .map(WorkbookGrader::optionText).anyMatch(option::equals)).toList();
                marks.add(new Mark(expected.isEmpty() ? null : expected.contains(optionText(input)), answer, null));
            } else if (particles.containsKey(f)) {
                var review = particleReviews.get(f);
                if (review == null && !input.isBlank()) {
                    review = reviewer.orElseThrow(WorkbookGrader::unavailable)
                            .review(particles.get(f), input, null);
                    if (review == null) throw unavailable();
                }
                marks.add(new Mark(review != null && List.of("EXACT", "ACCEPTED").contains(review.status()), particles.get(f), review));
            } else {
                marks.add(new Mark(null, answer, null));
            }
        }
        return marks;
    }

    private static String[] referenceFields(String reference, int count) {
        if (count == 1) return new String[] {reference};
        var fields = reference.split("、", -1);
        if (fields.length != count) fields = reference.split("[、。\\r\\n]+", -1);
        return fields;
    }

    private static String optionText(String value) {
        String plain = RUBY.matcher(value).replaceAll("$1");
        var normalized = Normalizer.normalize(plain, Normalizer.Form.NFKC)
                .replaceAll("[\\s\\p{Z}]+|[。.(]+$", "");
        var out = new StringBuilder(normalized.length());
        for (char ch : normalized.toCharArray()) out.append(ch >= 'ァ' && ch <= 'ヶ' ? (char) (ch - 0x60) : ch);
        return out.toString();
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Kai Nihongo chưa sẵn sàng để chấm trợ từ.");
    }
}
