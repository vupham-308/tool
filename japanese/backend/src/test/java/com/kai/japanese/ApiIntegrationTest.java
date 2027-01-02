package com.kai.japanese;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.model.AnswerKey;
import com.kai.japanese.repository.AnswerKeyRepository;
import com.kai.japanese.storage.LessonObjects;

/** Media links and progress through the HTTP API (H2 in memory, tokens mocked). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:jp;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.sql.init.mode=never",
        "app.storage.account-id=acc123",
        "app.storage.bucket=kai-files",
        "app.storage.access-key-id=AKTEST",
        "app.storage.secret-access-key=secret",
})
@AutoConfigureMockMvc
@DirtiesContext
class ApiIntegrationTest {

    private static final String YOU = UUID.randomUUID().toString();
    private static final String AN = UUID.randomUUID().toString();
    private static final String THIRD = UUID.randomUUID().toString();

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @Autowired
    AnswerKeyRepository keys;

    @MockitoBean
    LessonObjects lessonObjects;

    private JsonNode call(MockHttpServletRequestBuilder req, String user, Object body, int expect) throws Exception {
        if (user != null) req.with(jwt().jwt(j -> j.subject(user).claim("role", "USER")));
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    @Test
    void configIsPublicEverythingElseNeedsSignIn() throws Exception {
        assertThat(call(get("/api/config"), null, null, 200).get("media").asBoolean()).isTrue();
        call(post("/api/library/sign"), null, Map.of("paths", List.of("choukai/index.json")), 401);
        call(get("/api/progress/choukai"), null, null, 401);
    }

    @Test
    void vocabularyProgressImportsResumesAndRejectsStaleWrites() throws Exception {
        String path = "/api/vocab-progress/33";
        String learner = UUID.randomUUID().toString();
        call(get(path), null, null, 401);
        assertThat(call(get(path), learner, null, 200).path("revision").asLong()).isZero();
        var state = Map.of("runs", Map.of("guided", Map.of("pos", 1, "items", List.of(
                Map.of("id", 2, "type", "read"), Map.of("id", 1, "type", "context", "retry", true)))),
                "stats", Map.of(), "days", Map.of(), "prefs", Map.of("ruby", false),
                "stars", List.of("1-0"), "guidedDone", false);
        var first = Map.of("revision", 0, "schemaVersion", 1, "state", state);
        assertThat(call(put(path), learner, first, 200).path("revision").asLong()).isEqualTo(1);
        assertThat(call(put(path), learner, first, 200).path("revision").asLong()).isEqualTo(1);
        assertThat(call(get(path), learner, null, 200).path("state")).isEqualTo(json.valueToTree(state));
        assertThat(call(get(path), AN, null, 200).path("state").isNull()).isTrue();

        var changed = new java.util.HashMap<>(state);
        changed.put("stars", List.of("2-1"));
        var second = Map.of("revision", 1, "schemaVersion", 1, "state", changed);
        assertThat(call(put(path), learner, second, 200).path("revision").asLong()).isEqualTo(2);
        assertThat(call(put(path), learner, first, 409).path("state")).isEqualTo(json.valueToTree(changed));
        call(put(path), learner, Map.of("revision", 2, "schemaVersion", 1, "state", List.of()), 400);
        assertThat(call(get("/api/vocab-progress/34"), learner, null, 200).path("state").isNull()).isTrue();
        assertThat(call(put("/api/vocab-progress/40"), learner, first, 200).path("revision").asLong()).isEqualTo(1);
        assertThat(call(get(path), learner, null, 200).path("revision").asLong()).isEqualTo(2);
        call(get("/api/vocab-progress/41"), learner, null, 404);
    }

    @Test
    void onlyOneDeviceCanCreateTheVocabularySnapshot() throws Exception {
        String path = "/api/vocab-progress/33";
        String learner = UUID.randomUUID().toString();
        try (var workers = java.util.concurrent.Executors.newFixedThreadPool(2)) {
            var start = new java.util.concurrent.CountDownLatch(1);
            java.util.function.Function<String, java.util.concurrent.Future<Integer>> save = star -> workers.submit(() -> {
                start.await();
                var state = Map.of("runs", Map.of(), "stats", Map.of(), "days", Map.of(),
                        "prefs", Map.of(), "stars", List.of(star), "guidedDone", false);
                var request = put(path).with(jwt().jwt(j -> j.subject(learner)))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("revision", 0, "schemaVersion", 1, "state", state)));
                return mvc.perform(request).andReturn().getResponse().getStatus();
            });
            var first = save.apply("1-0");
            var second = save.apply("2-0");
            start.countDown();
            assertThat(List.of(first.get(), second.get())).containsExactlyInAnyOrder(200, 409);
        }
    }

    @Test
    void speechRequiresAuthenticationAndValidForm() throws Exception {
        call(post("/api/transcribe?form=kanji").contentType("audio/wav").content(new byte[44]), null, null, 401);
        call(post("/api/transcribe?form=unknown").contentType("audio/wav").content(new byte[44]), YOU, null, 400);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_ASR_FIXTURE", matches = ".+")
    void transcribesJapaneseInTheRequestedForm() throws Exception {
        byte[] audio = java.nio.file.Files.readAllBytes(java.nio.file.Path.of(System.getenv("KAI_ASR_FIXTURE")));
        var kanji = call(post("/api/transcribe?form=kanji").contentType("audio/wav").content(audio), YOU, null, 200);
        var kana = call(post("/api/transcribe?form=kana").contentType("audio/wav").content(audio), YOU, null, 200);
        var hiragana = call(post("/api/transcribe?form=hiragana").contentType("audio/wav").content(audio), YOU, null, 200);
        assertThat(kanji.path("text").asText()).contains("コンビニ").contains("行");
        assertThat(kana.path("text").asText()).contains("コンビニ").contains("いきます").doesNotMatch(".*\\p{IsHan}.*");
        assertThat(hiragana.path("text").asText()).contains("いきます").doesNotMatch(".*\\p{IsHan}.*");
        call(post("/api/transcribe?form=kana").contentType("audio/wav").content(new byte[44]), YOU, null, 400);
        call(post("/api/transcribe?form=kana").contentType("audio/wav").content(new byte[970_001]), YOU, null, 413);
    }

    @Test
    void signsLibraryLinks() throws Exception {
        JsonNode urls = call(post("/api/library/sign"), YOU,
                Map.of("paths", List.of("choukai/index.json", "choukai/26/A-01.mp3")), 200).get("urls");
        String mp3 = urls.get("choukai/26/A-01.mp3").asText();
        assertThat(mp3).startsWith("https://acc123.r2.cloudflarestorage.com/kai-files/library/japanese/choukai/26/A-01.mp3?")
                .contains("X-Amz-Expires=7200").contains("X-Amz-Signature=");
        assertThat(urls.get("choukai/index.json").asText()).contains("/library/japanese/choukai/index.json?");

        call(post("/api/library/sign"), YOU, Map.of("paths", List.of("../files/x")), 400);
        call(post("/api/library/sign"), YOU, Map.of("paths", List.of(".hidden")), 400);
        call(post("/api/library/sign"), YOU, Map.of("paths", List.of()), 400);
    }

    @Test
    void onlyAdminsEditLessonTextAndAStaleDraftCannotOverwriteIt() throws Exception {
        String url = "/api/library/edit/honsatsu/34";
        String key = "library/japanese/honsatsu/34/lesson.json";
        var admin = jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
        var source = """
                {"id":"34","sections":[{"no":3,"instructionJa":"書いてください。",
                "items":[{"prompt":"（ ）を書きます。","graded":[true]}]}]}
                """;
        when(lessonObjects.read(key)).thenReturn(snapshot(source, "\"v1\""));
        call(get(url), null, null, 401);
        call(get(url), YOU, null, 403);
        call(put(url), YOU, Map.of(), 403);
        JsonNode draft = json.readTree(mvc.perform(get(url).with(admin)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(draft.path("content").path("/sections/0/instructionJa").asText()).isEqualTo("書いてください。");
        assertThat(draft.path("content").has("/sections/0/items/0/graded")).isFalse();

        var changed = Map.of("/sections/0/items/0/prompt", "（　）に書きます。");
        mvc.perform(put(url).with(admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("version", "\"old\"", "content", changed))))
                .andExpect(status().isConflict());
        for (var invalid : List.of(Map.of("/sections/0/items/0/answer", "秘密"),
                Map.of("/sections/0/items/0/prompt", "空欄なし"))) {
            mvc.perform(put(url).with(admin).contentType(MediaType.APPLICATION_JSON)
                    .content(json.writeValueAsString(Map.of("version", "\"v1\"", "content", invalid))))
                    .andExpect(status().isBadRequest());
        }
        JsonNode saved = json.readTree(mvc.perform(put(url).with(admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("version", "\"v1\"", "content", changed)))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(saved.at("/sections/0/items/0/prompt").asText()).isEqualTo("（　）に書きます。");
        assertThat(saved.at("/sections/0/items/0/graded/0").asBoolean()).isTrue();
        verify(lessonObjects).write(eq(key), eq("\"v1\""), eq(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(saved)));
    }

    @Test
    void validatesVocabularyRowsBeforeSaving() throws Exception {
        String url = "/api/library/edit/vocabulary/26";
        String key = "library/japanese/vocabulary/26/lesson.json";
        var admin = jwt().authorities(new SimpleGrantedAuthority("ROLE_ADMIN"));
        var row = Map.of("section", "Từ vựng chính", "reading", "みます", "kana", "みます", "kanji", "見ます", "meaning", "xem");
        var pages = List.of(Map.of("sourcePage", 2, "entries", List.of(row)), Map.of("sourcePage", 3, "entries", List.of(row)));
        String source = json.writeValueAsString(Map.of("schema", 2, "id", "26", "pages", pages, "sections", List.of()));
        when(lessonObjects.read(key)).thenReturn(snapshot(source, "\"v1\""));
        mvc.perform(put(url).with(admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("version", "\"v1\"", "content", List.of(Map.of("sourcePage", 5))))))
                .andExpect(status().isBadRequest());
        JsonNode saved = json.readTree(mvc.perform(put(url).with(admin).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("version", "\"v1\"", "content", pages)))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(StandardCharsets.UTF_8));
        assertThat(saved.at("/pages/0/entries/0/meaning").asText()).isEqualTo("xem");
        verify(lessonObjects).write(eq(key), eq("\"v1\""), eq(json.writerWithDefaultPrettyPrinter().writeValueAsBytes(saved)));
    }

    private static LessonObjects.Snapshot snapshot(String value, String version) {
        return new LessonObjects.Snapshot(value.getBytes(StandardCharsets.UTF_8), version);
    }

    @Test
    void savesAnswersNewestWins() throws Exception {
        long t = System.currentTimeMillis() - 60_000;
        Map<String, Object> picks = Map.of("0", Map.of("0", "b"));
        JsonNode saved = call(put("/api/progress/choukai/26/3"), YOU,
                Map.of("picks", picks, "checked", false, "at", t), 200);
        assertThat(saved.get("picks").get("0").get("0").asText()).isEqualTo("b");
        assertThat(saved.get("ok").isNull()).isTrue();

        // checked with a score
        call(put("/api/progress/choukai/26/3"), YOU,
                Map.of("picks", Map.of("0", Map.of("0", "a")), "checked", true, "ok", 3, "all", 4, "at", t + 1000), 200);
        // an older save arriving late changes nothing
        JsonNode late = call(put("/api/progress/choukai/26/3"), YOU,
                Map.of("picks", Map.of(), "checked", false, "at", t + 500), 200);
        assertThat(late.get("checked").asBoolean()).isTrue();
        assertThat(late.get("ok").asInt()).isEqualTo(3);

        call(put("/api/progress/choukai/27/1"), YOU, Map.of("picks", Map.of(), "checked", false), 200);
        JsonNode list = call(get("/api/progress/choukai"), YOU, null, 200);
        assertThat(list).hasSize(2);
        assertThat(list.get(0).get("lesson").asText()).isEqualTo("26");
        assertThat(list.get(0).get("all").asInt()).isEqualTo(4);

        // only your own
        assertThat(call(get("/api/progress/choukai"), AN, null, 200)).isEmpty();
        assertThat(call(get("/api/progress/other"), YOU, null, 200)).isEmpty();
    }

    @Test
    void rejectsBadInput() throws Exception {
        call(put("/api/progress/choukai/26/0"), YOU, Map.of("picks", Map.of(), "checked", false), 400);
        call(put("/api/progress/bad course/26/1"), YOU, Map.of("picks", Map.of(), "checked", false), 400);
        call(put("/api/progress/choukai/26/1"), YOU, Map.of("picks", List.of(1), "checked", false), 400);
        call(put("/api/progress/choukai/26/1"), YOU, Map.of("picks", Map.of(), "checked", true, "ok", 5, "all", 4), 400);
        call(put("/api/progress/choukai/26/1"), YOU, Map.of("picks", Map.of("x", "y".repeat(25_000)), "checked", false), 400);
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void keepsUncertainWorkbookFieldsOutOfTheScore() throws Exception {
        var source = """
                {"sections":[{"no":1,"blocks":[{"items":[
                    {"label":"1","fields":4,"text":"朝は駅（　）行きます。学校（　）遊びます。図書館（　）勉強します。机（　）白いです。"}
                ]}],"solutions":[{"label":"1","text":"に、で、で、が"}]}]}
                """;
        when(lessonObjects.read("library/japanese/bunkei/30/lesson.json")).thenReturn(snapshot(source, "\"v1\""));
        var picks = Map.of("0", "へ", "1", "で", "2", "へ", "3", "は");
        var result = call(post("/api/grade/bunkei/30/1"), YOU, Map.of("picks", Map.of("1", picks)), 200);
        assertThat(result.path("ok").asInt()).isEqualTo(2);
        assertThat(result.path("all").asInt()).isEqualTo(3);
        var marks = result.at("/items/0");
        assertThat(marks.at("/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(marks.at("/1/review/status").asText()).isEqualTo("EXACT");
        assertThat(marks.at("/2/right").asBoolean()).isFalse();
        assertThat(marks.at("/3/review/status").asText()).isEqualTo("UNKNOWN");
        assertThat(marks.at("/3/right").isNull()).isTrue();
        assertThat(call(post("/api/grade/bunkei/30/1/items/1"), YOU, Map.of("picks", picks), 200)).isEqualTo(marks);
    }

    @Test
    @org.junit.jupiter.api.condition.DisabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void workbookWithoutKaiStillGradesChoicesAndReportsWhenParticlesAreUnavailable() throws Exception {
        var fixture = """
                {"sections":[{"no":1,"blocks":[{"items":[
                  {"label":"a","fields":1,"text":"雨（　）降ります。"},
                  {"label":"b","fields":1,"text":"〔赤、青〕"}
                ]}],"solutions":[{"label":"a","text":"が"},{"label":"b","text":"赤"}]}]}
                """;
        when(lessonObjects.read("library/japanese/bunkei/30/lesson.json")).thenReturn(snapshot(fixture, "\"v1\""));
        call(post("/api/grade/bunkei/30/1/items/a"), YOU, Map.of("picks", Map.of("0", "が")), 503);
        var marks = call(post("/api/grade/bunkei/30/1/items/b"), YOU, Map.of("picks", Map.of("0", "赤")), 200);
        assertThat(marks.at("/0/right").asBoolean()).isTrue();
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void scoresWorkbookParticlesAndChoicesButLeavesWritingForComparison() throws Exception {
        var source = """
                {"id":"30","sections":[{"no":1,"blocks":[{"items":[
                    {"label":"1","fields":2,"text":"朝は学校（　）行きます。午後は公園（　）遊びます。"},
                    {"label":"2","fields":1,"text":"〔{赤|あか}、{青|あお}〕を選びます。"},
                    {"label":"3","fields":1,"text":"自分のことを書いてください。"},
                    {"label":"4","fields":2,"text":"ケーキ（　）チョコレート（　）好きです。"}
                ]}],"solutions":[
                    {"label":"1","text":"に、で"},
                    {"label":"2","text":"{赤|あか}"},
                    {"label":"3","text":"毎日勉強します。"},
                    {"label":"4","text":"とか、とか"}
                ]}]}
                """;
        when(lessonObjects.read("library/japanese/bunkei/30/lesson.json")).thenReturn(snapshot(source, "\"v1\""));
        var result = call(post("/api/grade/bunkei/30/1"), YOU, Map.of("picks", Map.of(
                "1", Map.of("0", "へ", "1", "で"), "2", Map.of("0", "青"),
                "3", Map.of("0", "日本語を話します。"), "4", Map.of("0", "とか", "1", "と"))), 200);
        assertThat(result.path("ok").asInt()).isEqualTo(3);
        assertThat(result.path("all").asInt()).isEqualTo(4);
        assertThat(result.at("/items/0/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(result.at("/items/0/0/right").asBoolean()).isTrue();
        assertThat(result.at("/items/1/0/right").asBoolean()).isFalse();
        assertThat(result.at("/items/2/0/right").isNull()).isTrue();
        assertThat(result.at("/items/3/0/right").asBoolean()).isTrue();
        assertThat(result.at("/items/3/1/right").isNull()).isTrue();

        String item = "/api/grade/bunkei/30/1/items/1";
        var rowRequest = Map.of("picks", Map.of("0", "へ", "1", "で"));
        call(post(item), null, rowRequest, 401);
        call(post(item), YOU, Map.of("picks", List.of("へ", "で")), 400);
        call(post(item), YOU, Map.of("picks", Map.of("2", "に")), 400);
        call(post(item), YOU, Map.of("picks", Map.of("0", List.of("へ"))), 400);
        var row = call(post(item), YOU, rowRequest, 200);
        assertThat(row).isEqualTo(result.at("/items/0"));
        assertThat(row.at("/0/review/message").asText()).isNotBlank();
        call(post("/api/grade/bunkei/30/1/items/99"), YOU, rowRequest, 404);
        var attempts = call(get("/api/progress/bunkei/30/1/attempts"), YOU, null, 200);
        assertThat(attempts.size()).isZero();
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_BROWSER_BASE", matches = ".+")
    void workbookBrowserUsesTheSameBackendForBothChecks(@org.junit.jupiter.api.io.TempDir java.nio.file.Path work) throws Exception {
        String fixture = """
                {"id":"30","title":"Bài 30","sections":[{"no":1,"blocks":[{"page":1,"items":[
                {"label":"1","fields":2,"text":"雪（　）降ったら、駅（　）行きます。"},
                {"label":"2","fields":1,"text":"机（　）白いです。"},
                {"label":"3","fields":1,"text":"正しい色を選びます。〔赤、青〕"}
                ]}],"solutions":[{"label":"1","text":"が、に"},{"label":"2","text":"が"},{"label":"3","text":"赤"}]}]}
                """;
        when(lessonObjects.read("library/japanese/bunkei/30/lesson.json")).thenReturn(snapshot(fixture, "\"v1\""));
        var source = java.nio.file.Files.writeString(work.resolve("lesson.json"), fixture);
        var bridge = com.sun.net.httpserver.HttpServer.create(new java.net.InetSocketAddress("127.0.0.1", 0), 0);
        bridge.createContext("/api/grade/bunkei/30/1", exchange -> {
            try (exchange) {
                var request = post(exchange.getRequestURI().getPath()).contentType(MediaType.APPLICATION_JSON)
                        .with(jwt().jwt(j -> j.subject(YOU).claim("role", "USER")))
                        .content(exchange.getRequestBody().readAllBytes());
                var response = mvc.perform(request).andReturn().getResponse();
                byte[] bytes = response.getContentAsByteArray();
                exchange.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
                exchange.sendResponseHeaders(response.getStatus(), bytes.length);
                exchange.getResponseBody().write(bytes);
            } catch (Exception failure) {
                throw new java.io.IOException("Local workbook test bridge failed", failure);
            }
        });
        bridge.start();
        try {
            var log = work.resolve("browser.log");
            var command = new ProcessBuilder("python", "../../hub/frontend/test/workbook-browser.py", source.toString(),
                    System.getenv("KAI_BROWSER_BASE"), "http://127.0.0.1:" + bridge.getAddress().getPort())
                    .redirectErrorStream(true).redirectOutput(log.toFile());
            command.environment().put("PYTHONIOENCODING", "utf-8");
            var test = command.start();
            try {
                assertThat(test.waitFor(90, java.util.concurrent.TimeUnit.SECONDS)).isTrue();
                assertThat(test.exitValue()).as(java.nio.file.Files.readString(log)).isZero();
            } finally {
                if (test.isAlive()) test.destroyForcibly();
            }
        } finally {
            bridge.stop(0);
        }
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void explainsConditionalInBothCoursesUsingTrustedPrompt() throws Exception {
        String prompt = "雪（　）降ったら、駅（　）行きます。";
        var workbook = """
                {"sections":[{"no":1,"blocks":[{"items":[{"label":"a","fields":2,"text":"%s"}]}],
                "solutions":[{"label":"a","text":"が、に"}]}]}
                """.formatted(prompt);
        when(lessonObjects.read("library/japanese/bunkei/30/lesson.json")).thenReturn(snapshot(workbook, "\"v1\""));
        var honsatsu = """
                {"id":"30","sections":[{"no":1,"items":[{"prompt":"%s"}]}]}
                """.formatted(prompt);
        when(lessonObjects.read("library/japanese/honsatsu/30/lesson.json")).thenReturn(snapshot(honsatsu, "\"v1\""));
        keys.save(new AnswerKey("honsatsu", "30", 1, """
                [{"text":[true,true],"answer":["が","に"]}]
                """));

        var picks = Map.of("0", "は", "1", "へ");
        var item = call(post("/api/grade/bunkei/30/1/items/a"), YOU, Map.of("picks", picks), 200);
        var section = call(post("/api/grade/bunkei/30/1"), YOU, Map.of("picks", Map.of("a", picks)), 200);
        assertThat(section.at("/items/0")).isEqualTo(item);
        assertThat(section.path("ok").asInt()).isEqualTo(1);
        assertThat(section.path("all").asInt()).isEqualTo(1);
        assertThat(item.at("/0/right").isNull()).isTrue();
        assertThat(item.at("/0/review/status").asText()).isEqualTo("CONTEXT_DEPENDENT");
        assertThat(item.at("/0/review/ruleId").asText()).isEqualTo("conditional.subject");
        assertThat(item.at("/0/review/evidence/subject").asText()).isEqualTo("雪");
        assertThat(item.at("/0/review/explanation").asText()).contains("降る");
        assertThat(item.at("/1/review/status").asText()).isEqualTo("ACCEPTED");
        var incomplete = call(post("/api/grade/bunkei/30/1/items/a"), YOU, Map.of("picks", Map.of("0", "が")), 200);
        assertThat(incomplete.at("/1/review/status").asText()).isEqualTo("UNANSWERED");
        assertThat(incomplete.at("/1/right").asBoolean()).isFalse();
        var textbook = call(post("/api/grade/honsatsu/30/1"), YOU, Map.of("picks", Map.of("0", picks)), 200);
        assertThat(textbook.at("/items/0/0/review")).isEqualTo(item.at("/0/review"));
        assertThat(textbook.path("all").asInt()).isZero();
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void usesPrivateTextbookNotesWithTranscribedPrompt() throws Exception {
        var textbook = """
                {"id":"32","sections":[{"no":2,"items":[{"prompt":"","gradingPrompt":"ニュース（　）見ません。"}]}]}
                """;
        when(lessonObjects.read("library/japanese/honsatsu/32/lesson.json")).thenReturn(snapshot(textbook, "\"notes\""));
        keys.save(new AnswerKey("honsatsu", "32", 2, """
                [{"text":[true],"answer":["しか"],"particleNotes":{"0":"ニュースしか đi với phủ định 見ません để nói chỉ xem tin tức."}}]
                """));
        var result = call(post("/api/grade/honsatsu/32/2"), YOU,
                Map.of("picks", Map.of("0", Map.of("0", "も")), "record", false), 200);
        var review = result.at("/items/0/0/review");
        assertThat(review.path("source").asText()).isEqualTo("reviewed_context");
        assertThat(review.path("status").asText()).isEqualTo("UNKNOWN");
        assertThat(review.path("explanation").asText()).contains("見ません", "“cũng”");
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void acceptsSensoryCauseInTextbookAndWorkbook() throws Exception {
        String prompt = "ここは{車|くるま}の{音|おと}（　）うるさいです。";
        var workbook = """
                {"sections":[{"no":1,"blocks":[{"items":[{"label":"2","fields":1,"text":"%s"}]}],
                "solutions":[{"label":"2","text":"が"}]}]}
                """.formatted(prompt);
        var textbook = """
                {"id":"32","sections":[{"no":1,"items":[{"prompt":"%s"}]}]}
                """.formatted(prompt);
        when(lessonObjects.read("library/japanese/bunkei/32/lesson.json")).thenReturn(snapshot(workbook, "\"v1\""));
        when(lessonObjects.read("library/japanese/honsatsu/32/lesson.json")).thenReturn(snapshot(textbook, "\"v1\""));
        keys.save(new AnswerKey("honsatsu", "32", 1, """
                [{"text":[true],"answer":["が"]}]
                """));

        var picks = Map.of("0", "で");
        var item = call(post("/api/grade/bunkei/32/1/items/2"), YOU, Map.of("picks", picks), 200);
        var section = call(post("/api/grade/bunkei/32/1"), YOU, Map.of("picks", Map.of("2", picks)), 200);
        var grade = call(post("/api/grade/honsatsu/32/1"), YOU,
                Map.of("picks", Map.of("0", picks), "record", false), 200);
        assertThat(section.at("/items/0")).isEqualTo(item);
        assertThat(item.at("/0/right").asBoolean()).isTrue();
        assertThat(item.at("/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(item.at("/0/review/evidence/phrase").asText()).isEqualTo("車の音");
        assertThat(item.at("/0/review/explanation").asText()).contains("車の音がうるさい");
        assertThat(grade.at("/items/0/0/review")).isEqualTo(item.at("/0/review"));
        assertThat(grade.at("/items/0/0/answer").asText()).isEqualTo("が");
        var wrong = call(post("/api/grade/bunkei/32/1/items/2"), YOU,
                Map.of("picks", Map.of("0", "に")), 200);
        assertThat(wrong.at("/0/review/status").asText()).isEqualTo("INCORRECT");
        assertThat(wrong.at("/0/review/evidence/suggestedSentence").asText()).isEqualTo("ここは車の音がうるさいです。");
        var exact = call(post("/api/grade/honsatsu/32/1"), YOU,
                Map.of("picks", Map.of("0", Map.of("0", "が")), "record", false), 200);
        assertThat(exact.at("/items/0/0/review/status").asText()).isEqualTo("EXACT");
        assertThat(exact.at("/items/0/0/review/explanation").asText()).contains("車の音");
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void reviewsMonetaryFormAndFlagsSuspectReferenceInBothCourses() throws Exception {
        String prompt = "外国旅行のとき、お金は現金（　）持って行かないほうがいいですよ。";
        var workbook = """
                {"sections":[{"no":1,"blocks":[{"items":[{"label":"4","fields":1,"text":"%s"}]}],
                "solutions":[{"label":"4","text":"で"}]}]}
                """.formatted(prompt);
        var textbook = """
                {"id":"32","sections":[{"no":1,"items":[{"prompt":"%s"}]}]}
                """.formatted(prompt);
        var workbookKey = "library/japanese/bunkei/32/lesson.json";
        when(lessonObjects.read(workbookKey)).thenReturn(snapshot(workbook, "\"v1\""));
        when(lessonObjects.read("library/japanese/honsatsu/32/lesson.json")).thenReturn(snapshot(textbook, "\"v1\""));
        var picks = Map.of("0", "を");
        var itemPath = "/api/grade/bunkei/32/1/items/4";
        var item = call(post(itemPath), YOU, Map.of("picks", picks), 200);
        var section = call(post("/api/grade/bunkei/32/1"), YOU, Map.of("picks", Map.of("4", picks)), 200);
        assertThat(section.at("/items/0")).isEqualTo(item);
        assertThat(item.at("/0/right").isNull()).isTrue();
        assertThat(item.at("/0/review/status").asText()).isEqualTo("PARTIAL");
        assertThat(item.at("/0/review/evidence/suggestedSentence").asText()).isEqualTo(prompt.replace("（　）", "で"));
        keys.save(new AnswerKey("honsatsu", "32", 1, "[{\"text\":[true],\"answer\":[\"て\"]}]"));
        when(lessonObjects.read(workbookKey)).thenReturn(snapshot(workbook.replace("\"text\":\"で\"", "\"text\":\"て\""), "\"v2\""));
        var staleItem = call(post(itemPath), YOU, Map.of("picks", picks), 200);
        var grade = call(post("/api/grade/honsatsu/32/1"), YOU,
                Map.of("picks", Map.of("0", picks), "record", false), 200);
        assertThat(staleItem.at("/0/review/status").asText()).isEqualTo("CONTEXT_DEPENDENT");
        assertThat(staleItem.at("/0/review/evidence/unverifiedReference").asText()).isEqualTo("true");
        assertThat(grade.at("/items/0/0/review")).isEqualTo(staleItem.at("/0/review"));
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void workbookWritingExplainsKnownGrammarMismatchWithoutScoring() throws Exception {
        var source = """
                {"sections":[{"no":1,"blocks":[{"instruction":"命令形にしてください。","items":[
                  {"label":"1","fields":1,"text":"走ります"}
                ]}],"solutions":[{"label":"1","text":"走れ"}]}]}
                """;
        when(lessonObjects.read("library/japanese/bunkei/33/lesson.json")).thenReturn(snapshot(source, "\"v1\""));
        var result = call(post("/api/grade/bunkei/33/1"), YOU,
                Map.of("picks", Map.of("1", Map.of("0", "走る"))), 200);
        assertThat(result.path("all").asInt()).isZero();
        var mark = result.at("/items/0/0");
        assertThat(mark.path("advisory").asBoolean()).isTrue();
        assertThat(mark.at("/review/message").asText()).contains("mệnh lệnh");
        assertThat(mark.at("/review/suggestion").asText()).isEqualTo("走れ");
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void reviewsTextWithoutChangingScore() throws Exception {
        keys.save(new AnswerKey("honsatsu", "33", 21, json.writeValueAsString(List.of(
                Map.of("text", List.of(true), "answer", List.of("{走れ|はしれ}。"))))));
        JsonNode result = call(post("/api/grade/honsatsu/33/21"), YOU,
                Map.of("picks", Map.of("0", Map.of("0", "はしろ"))), 200);
        assertThat(result.at("/items/0/0/review/status").asText()).isEqualTo("INCORRECT");
        assertThat(result.at("/items/0/0/right").isNull()).isTrue();
        assertThat(result.path("all").asInt()).isZero();
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void reviewsPromptAndPreviousTurns() throws Exception {
        keys.save(new AnswerKey("honsatsu", "29", 97, """
                [{"text":[true],"answer":["書ける"]},
                 {"text":[true],"answer":["私は明日東京に行きます"]},
                 {"text":[true],"answer":["私は明日東京に行きます"]},
                 {"text":[true],"answer":["この箱を使った"]},
                 {"text":[true],"answer":["何歳になったんですか"]}]
                """));
        var source = """
                {"id":"29","sections":[{"no":97,"items":[
                    {"fields":[{"label":"可能形"}],"prompt":"書きます"},
                    {"turns":["私は明日東京に行きます。","あなたは？"]},
                    {"turns":["私は今日大阪に行きます。","あなたは？"]},
                    {"prompt":"「この箱を使いました」と伝えてください","referent":"NEAR_LISTENER"},
                    {"prompt":"（　）。……12歳になりました。"}
                ]}]}
                """;
        when(lessonObjects.read("library/japanese/honsatsu/29/lesson.json")).thenReturn(snapshot(source, "\"v1\""));
        var result = call(post("/api/grade/honsatsu/29/97"), YOU, Map.of("picks", Map.of(
                "0",Map.of("0","書かれる"), "1",Map.of("0","明日東京に行きます"),
                "2",Map.of("0","明日東京に行きます"), "3",Map.of("0","その箱を使った"), "4",Map.of("0","いつになったんですか")), "record",false),200);
        assertThat(result.at("/items/0/0/review/status").asText()).isEqualTo("GRAMMAR_MISMATCH");
        assertThat(result.at("/items/1/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(result.at("/items/2/0/review/status").asText()).isEqualTo("UNKNOWN");
        assertThat(result.at("/items/3/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(result.at("/items/4/0/review/status").asText()).isEqualTo("MEANING_CHANGED");
        assertThat(result.at("/items/4/0/review/end").asInt()).isEqualTo(2);
        assertThat(result.path("all").asInt()).isZero();
    }

    @Test
    @org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable(named = "KAI_DICTIONARY", matches = ".+")
    void reviewsEveryParticleInTheSentenceAndAcceptsAnAlternative() throws Exception {
        keys.save(new AnswerKey("honsatsu", "27", 98, """
                [{"text":[true,true],"answer":["で","に"]},
                 {"text":[true,true],"answer":["に","で"]},
                 {"text":[true],"answer":["で"]},
                 {"text":[true,true],"answer":["から","が"]}]
                """));
        var source = """
                {"id":"27","sections":[{"no":98,"items":[
                  {"prompt":"{駅|えき}（　）{電車|でんしゃ}（　）{乗|の}ります。"},
                  {"prompt":"朝は学校（　）行きます。午後は公園（　）遊びます。"},
                  {"prompt":"","promptImage":"example.jpg"},
                  {"prompt":"2{階|かい}（　）{山|やま}（　）{見|み}えます。"}
                ]}]}
                """;
        var path = "library/japanese/honsatsu/27/lesson.json";
        when(lessonObjects.read(path)).thenReturn(snapshot(source, "\"v1\""));
        var request = Map.of("picks", Map.of(
                "0", Map.of("0", "に", "1", "で"),
                "1", Map.of("0", "へ", "1", "で"),
                "2", Map.of("0", "で"),
                "3", Map.of("0", "から", "1", "が")), "record", false);
        JsonNode result = call(post("/api/grade/honsatsu/27/98"), YOU, request, 200);
        assertThat(result.at("/items/0/0/review/status").asText()).isEqualTo("INCORRECT");
        assertThat(result.at("/items/0/0/review/message").asText()).contains("nơi diễn ra hành động");
        assertThat(result.at("/items/0/1/review/status").asText()).isEqualTo("INCORRECT");
        assertThat(result.at("/items/0/1/review/message").asText()).contains("phương tiện bạn lên");
        assertThat(result.at("/items/1/0/review/status").asText()).isEqualTo("ACCEPTED");
        assertThat(result.at("/items/1/0/answer").asText()).isEqualTo("に");
        assertThat(result.at("/items/1/1/review/status").asText()).isEqualTo("EXACT");
        assertThat(result.at("/items/2/0/review/status").asText()).isEqualTo("EXACT");
        assertThat(result.at("/items/2/0/review/message").asText()).contains("Cần câu đề đầy đủ");
        assertThat(result.at("/items/3/0/review/message").asText()).contains("vị trí quan sát");
        assertThat(result.at("/items/3/1/review/message").asText()).contains("thứ nhìn thấy");
        assertThat(result.path("all").asInt()).isZero();
        verify(lessonObjects).read(path);
        assertThat(call(get("/api/progress/honsatsu/27/98/attempts"), YOU, null, 200)).isEmpty();
    }

    @Test
    void gradesOnTheServerAndKeepsLatestAttempts() throws Exception {
        // 28/2: item 0 is an example; item 1 = option "b" + a text field (kanji or reading); item 2 = keywords
        keys.save(new AnswerKey("choukai", "28", 2, json.writeValueAsString(List.of(
                Map.of("example", true),
                Map.of("text", List.of(false, true), "answer", List.of("b", "{悪|わる}い／よくない")),
                Map.of("text", List.of(true, false), "answer", Arrays.asList(Map.of("any", List.of("{食堂|しょくどう}"), "show", "{大学|だいがく}の{食堂|しょくどう}"), null))))
                .replace("{\"example\":true}", "null")));
        String url = "/api/grade/choukai/28/2";
        call(post(url), null, Map.of("picks", Map.of()), 401);
        call(post("/api/grade/choukai/99/1"), YOU, Map.of("picks", Map.of()), 404);

        JsonNode r = call(post(url), YOU, Map.of("picks",
                Map.of("1", Map.of("0", "b", "1", "ワルイ"), "2", Map.of("0", "大学の食堂です。")), "record", true), 200);
        assertThat(r.get("ok").asInt()).isEqualTo(1);
        assertThat(r.get("all").asInt()).isEqualTo(1);
        assertThat(r.get("items").get(0).isNull()).isTrue();
        assertThat(r.get("items").get(2).get(0).get("answer").asText()).isEqualTo("{大学|だいがく}の{食堂|しょくどう}");
        assertThat(r.get("items").get(2).get(1).isNull()).isTrue();

        r = call(post(url), YOU, Map.of("picks", Map.of("1", Map.of("0", "a", "1", "良くない"))), 200);
        assertThat(r.get("ok").asInt()).isZero();
        assertThat(r.get("items").get(1).get(0).get("answer").asText()).isEqualTo("b");
        assertThat(r.get("items").get(1).get(1).get("right").isNull()).isTrue();

        // A checked save gets the server's score, with typed responses excluded.
        JsonNode saved = call(put("/api/progress/choukai/28/2"), THIRD,
                Map.of("picks", Map.of("1", Map.of("0", "b", "1", "よくない")), "checked", true, "ok", 3, "all", 3), 200);
        assertThat(saved.get("ok").asInt()).isEqualTo(1);
        assertThat(saved.get("all").asInt()).isEqualTo(1);

        // Only explicit checks replace the last saved result.
        for (int i = 0; i < 4; i++) {
            call(post(url), YOU, Map.of("picks", Map.of("1", Map.of("0", i % 2 == 0 ? "a" : "b")), "record", true), 200);
        }
        JsonNode list = call(get("/api/progress/choukai/28/2/attempts"), YOU, null, 200);
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("ok").asInt()).isEqualTo(1);
        assertThat(call(get("/api/progress/choukai/28/2/attempts"), AN, null, 200)).isEmpty();
        call(post("/api/progress/choukai/28/2/attempts"), YOU, Map.of("picks", Map.of(), "ok", 1, "all", 1), 405);
    }
}
