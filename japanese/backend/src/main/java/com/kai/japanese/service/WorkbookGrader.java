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
        return grade(loadSection(lesson, section), picks);
    }

    List<Mark> gradeItem(String lesson, int section, String label, JsonNode picks) {
        JsonNode unit = loadSection(lesson, section);
        for (var block : unit.path("blocks")) {
            for (var item : block.path("items")) {
                if (label.equals(item.path("label").asText())) {
                    validateFields(picks, item.path("fields").asInt(1));
                    String reference = solutions(unit).getOrDefault(label, "");
                    return gradeItem(block, item, reference, picks);
                }
            }
        }
        throw new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy câu trong Sách bài tập.");
    }

    private JsonNode loadSection(String lesson, int section) {
        if (!LESSON.matcher(lesson).matches()) throw new ApiException(HttpStatus.BAD_REQUEST, "Bài không hợp lệ.");
        var snapshot = objects.read(LibraryService.PREFIX + "bunkei/" + lesson + "/lesson.json");
        try {
            for (JsonNode unit : json.readTree(snapshot.body()).path("sections")) {
                if (unit.path("no").asInt() == section) return unit;
            }
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Không đọc được dữ liệu Sách bài tập.");
        }
        throw new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy mục trong Sách bài tập.");
    }

    private static Map<String, String> solutions(JsonNode section) {
        var solutions = new HashMap<String, String>();
        for (var row : section.path("solutions")) solutions.put(row.path("label").asText(), row.path("text").asText());
        return solutions;
    }

    Result grade(JsonNode section, JsonNode picks) {
        var solutions = solutions(section);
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
        if (item.path("gradingPrompt").isTextual()) {
            var gradingParts = GAP.split(item.path("gradingPrompt").asText(), -1);
            if (gradingParts.length == count + 1) parts = new ArrayList<>(Arrays.asList(gradingParts));
        }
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
            typed.add(picks.path(Integer.toString(f)).asText(""));
            String answer = answers[f].replaceFirst("^「+", "").strip();
            boolean hasOptions = f < choices.size() && !choices.get(f).isEmpty();
            if (!hasOptions && parts.size() == count + 1 && !block.hasNonNull("table")
                    && TextReviewer.possibleParticle(answer, typed.getLast())) {
                particles.put(f, answer);
            }
        }
        var particleReviews = Map.<Integer, TextReviewer.Review>of();
        if (particles.keySet().stream().anyMatch(f -> !typed.get(f).isBlank())) {
            boolean knownReference = particles.values().stream().anyMatch(answer -> TextReviewer.possibleParticle(answer, ""));
            if (knownReference && reviewer.isEmpty()) throw unavailable();
            var context = TextReviewer.Context.fromPrompt(item, "", prompt);
            if (reviewer.isPresent()) particleReviews = reviewer.get().reviewParticles(parts, particles, typed, context);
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
                var review = input.isBlank()
                        ? new TextReviewer.Review("UNANSWERED", "", "", -1, -1)
                        : particleReviews.get(f);
                if (review == null && TextReviewer.possibleParticle(particles.get(f), "")) throw unavailable();
                marks.add(new Mark(particleScore(review), particles.get(f), review));
            } else {
                var review = input.isBlank() || answer.isBlank() || block.hasNonNull("table")
                        || block.hasNonNull("passage") ? null
                        : reviewer.map(engine -> engine.review(answer, input, "bunkei",
                                TextReviewer.Context.fromPrompt(item, block.path("instruction").asText(""), prompt)))
                            .filter(feedback -> !"UNKNOWN".equals(feedback.status()) || !feedback.message().isBlank()).orElse(null);
                marks.add(new Mark(null, answer, review, review != null));
            }
        }
        return marks;
    }

    private static Boolean particleScore(TextReviewer.Review review) {
        if (review == null) return null;
        return switch (review.status()) {
            case "EXACT", "ACCEPTED" -> true;
            case "UNANSWERED" -> false;
            case "INCORRECT" -> review.message().isBlank() ? null : Boolean.FALSE;
            default -> null;
        };
    }

    private static void validateFields(JsonNode picks, int count) {
        for (var entry : picks.properties()) {
            if (!entry.getValue().isTextual() || !entry.getKey().matches("0|[1-9][0-9]{0,8}")
                    || Integer.parseInt(entry.getKey()) >= count)
                throw new ApiException(HttpStatus.BAD_REQUEST, "Ô trả lời không hợp lệ.");
        }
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
