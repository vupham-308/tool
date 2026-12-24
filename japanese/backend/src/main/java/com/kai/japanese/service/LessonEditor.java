package com.kai.japanese.service;

import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.storage.LessonObjects;

@Service
public class LessonEditor {
    private static final Set<String> COURSES = Set.of("honsatsu", "choukai", "mondai", "dokkai", "vocabulary");
    private static final Set<String> TEXT_FIELDS = Set.of("question", "instruction", "instructionJa",
            "prompt", "promptVi", "pre", "post", "passage", "title", "heading", "context", "example", "t");
    private static final Set<String> CONTAINERS = Set.of("sections", "readings", "items", "passage", "script");
    private static final Set<String> ENTRY_FIELDS = Set.of("section", "reading", "kana", "kanji", "meaning");
    private static final Set<String> VOCAB_SECTIONS = Set.of("Từ vựng chính", "Hội thoại", "Đọc thêm");
    private static final Pattern BLANK = Pattern.compile("（[\\s　]*）|\\([\\s　]*\\)");
    private static final Pattern READING_MARK = Pattern.compile("[{}\\[\\]ⅠⅡⅢ~～〜*※]");

    public record Draft(String version, JsonNode content) {}
    private record Editable(ObjectNode parent, String field) {}

    private final LessonObjects objects;
    private final ObjectMapper json;

    public LessonEditor(LessonObjects objects, ObjectMapper json) {
        this.objects = objects;
        this.json = json;
    }

    public Draft load(String course, String lesson) throws IOException {
        String key = key(course, lesson);
        var snapshot = objects.read(key);
        ObjectNode original = readLesson(snapshot, lesson);
        if ("vocabulary".equals(course)) {
            return new Draft(snapshot.version(), original.get("pages"));
        }
        ObjectNode content = json.createObjectNode();
        editableFields(original).forEach((path, target) -> content.set(path, target.parent().get(target.field())));
        return new Draft(snapshot.version(), content);
    }

    public JsonNode save(String course, String lesson, Draft draft) throws IOException {
        String key = key(course, lesson);
        if (draft.version() == null || draft.content() == null) throw invalid("Thiếu dữ liệu hoặc phiên bản JSON.");
        if (json.writeValueAsBytes(draft.content()).length > LessonObjects.MAX_BYTES) throw tooLarge();
        var snapshot = objects.read(key);
        if (!snapshot.version().equals(draft.version())) throw LessonObjects.conflict();
        ObjectNode original = readLesson(snapshot, lesson);
        if ("vocabulary".equals(course)) {
            validateVocabulary(original, draft.content());
            original.set("pages", draft.content());
        } else {
            applyText(original, draft.content());
        }
        byte[] saved = json.writerWithDefaultPrettyPrinter().writeValueAsBytes(original);
        if (saved.length > LessonObjects.MAX_BYTES) throw tooLarge();
        objects.write(key, snapshot.version(), saved);
        return original;
    }

    private static String key(String course, String lesson) {
        if (!COURSES.contains(course) || !lesson.matches("2[6-9]|[34][0-9]|50")) {
            throw invalid("Khóa học hoặc số bài không hợp lệ.");
        }
        return LibraryService.PREFIX + course + "/" + lesson + "/lesson.json";
    }

    private ObjectNode readLesson(LessonObjects.Snapshot snapshot, String lesson) throws IOException {
        JsonNode source = json.readTree(snapshot.body());
        if (!(source instanceof ObjectNode obj) || !lesson.equals(obj.path("id").asText())) {
            throw invalid("JSON nguồn không khớp với bài đang sửa.");
        }
        return obj;
    }

    private static Map<String, Editable> editableFields(ObjectNode source) {
        Map<String, Editable> fields = new LinkedHashMap<>();
        collect(source.path("sections"), "/sections", fields);
        collect(source.path("readings"), "/readings", fields);
        return fields;
    }

    private static void collect(JsonNode node, String path, Map<String, Editable> fields) {
        if (node.isArray()) {
            for (int i = 0; i < node.size(); i++) collect(node.get(i), path + "/" + i, fields);
        } else if (node instanceof ObjectNode obj) {
            obj.fields().forEachRemaining(entry -> {
                String key = entry.getKey();
                JsonNode value = entry.getValue();
                if (TEXT_FIELDS.contains(key) && value.isTextual()) {
                    fields.put(path + "/" + key, new Editable(obj, key));
                } else if (CONTAINERS.contains(key)) {
                    collect(value, path + "/" + key, fields);
                }
            });
        }
    }

    private static void applyText(ObjectNode lesson, JsonNode changes) {
        if (!changes.isObject()) throw invalid("Nội dung đề phải là một đối tượng JSON.");
        Map<String, Editable> fields = editableFields(lesson);
        changes.fields().forEachRemaining(change -> {
            String path = change.getKey();
            Editable target = fields.get(path);
            if (target == null || !change.getValue().isTextual()) throw invalid("Trường không thể sửa: " + path);
            String before = target.parent().path(target.field()).asText();
            String after = change.getValue().asText();
            if (before.equals(after)) return;
            if (after.length() > 30_000 || (!before.isBlank() && after.isBlank())) throw invalid("Nội dung không hợp lệ: " + path);
            if (BLANK.matcher(before).results().count() != BLANK.matcher(after).results().count()) {
                throw invalid("Giữ nguyên số ô trống trong đề: " + path);
            }
            target.parent().put(target.field(), after);
            if ("passage".equals(target.field())) target.parent().remove("passageWords");
            if ("t".equals(target.field()) || "prompt".equals(target.field())) target.parent().remove("w");
        });
    }

    private static void validateVocabulary(ObjectNode original, JsonNode pages) {
        if (original.path("schema").asInt() != 2 || !pages.isArray() || pages.size() != 2) {
            throw invalid("Từ vựng cần đúng hai trang nguồn dạng JSON schema 2.");
        }
        for (int i = 0; i < pages.size(); i++) {
            JsonNode page = pages.get(i);
            JsonNode entries = page.path("entries");
            if (!page.isObject() || page.size() != 2 || !page.path("sourcePage").isIntegralNumber()
                    || !page.path("sourcePage").equals(original.path("pages").path(i).path("sourcePage"))
                    || !entries.isArray() || entries.isEmpty()) {
                throw invalid("Kiểm tra sourcePage và entries ở trang " + (i + 1) + ".");
            }
            for (int j = 0; j < entries.size(); j++) {
                JsonNode row = entries.get(j);
                if (!row.isObject() || row.size() != ENTRY_FIELDS.size()
                        || ENTRY_FIELDS.stream().anyMatch(field -> !row.path(field).isTextual()
                                || (!"kanji".equals(field) && row.path(field).asText().isBlank()))
                        || !VOCAB_SECTIONS.contains(row.path("section").asText())
                        || READING_MARK.matcher(row.path("reading").asText()).find()) {
                    throw invalid("Mục từ " + (j + 1) + " ở trang " + (i + 1) + " chưa hợp lệ.");
                }
            }
        }
    }

    private static ApiException invalid(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }

    private static ApiException tooLarge() {
        return new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "JSON bài học quá lớn.");
    }
}
