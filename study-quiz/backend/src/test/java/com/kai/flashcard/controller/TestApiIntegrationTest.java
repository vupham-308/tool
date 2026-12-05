package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.flashcard.service.UserDirectory;

/** Tests ("Kiểm tra"): kept apart from the study progress, saved while being done, graded on the server, history. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-tests;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.limits.max-tests-per-set=2",
})
@AutoConfigureMockMvc
@DirtiesContext
class TestApiIntegrationTest {

    private static final String YOU = UUID.randomUUID().toString();
    private static final String AN = UUID.randomUUID().toString();
    private static final Map<String, String> EMAILS = Map.of(YOU, "you@test.vn", AN, "an@test.vn");

    @MockitoBean
    UserDirectory directory;

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private JsonNode call(MockHttpServletRequestBuilder req, String user, Object body, int expect) throws Exception {
        if (user != null) req.with(jwt().jwt(j -> j.subject(user).claim("role", "USER").claim("email", EMAILS.get(user))));
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    private static Map<String, Object> choice(String prompt, String correct) {
        return Map.of("type", "CHOICE", "prompt", prompt, "correct", List.of(correct),
                "options", List.of(Map.of("id", "o1", "text", "A"), Map.of("id", "o2", "text", "B")));
    }

    private static Map<String, Object> card(String key, String answer) {
        return Map.of("type", "FLASHCARD", "prompt", key, "answer", answer);
    }

    private static Map<String, Object> item(String id, String type, String dir, Boolean truth) {
        Map<String, Object> m = new HashMap<>(Map.of("questionId", id, "type", type));
        if (dir != null) m.put("dir", dir);
        if (truth != null) m.put("truth", truth);
        return m;
    }

    private static Map<String, Object> ans(int pos, Object answer) {
        Map<String, Object> m = new HashMap<>();
        m.put("position", pos);
        m.put("answer", answer);
        return m;
    }

    private static List<String> ids(JsonNode set) {
        List<String> out = new ArrayList<>();
        set.get("questions").forEach(n -> out.add(n.get("id").asText()));
        return out;
    }

    @Test
    void quizTest() throws Exception {
        JsonNode set = call(post("/api/sets"), YOU, Map.of("name", "HCM202", "kind", "QUIZ", "questions",
                List.of(choice("Q1", "o1"), choice("Q2", "o2"), choice("Q3", "o1"))), 201);
        String sid = set.get("id").asText();
        List<String> q = ids(set);
        String base = "/api/sets/" + sid + "/tests";

        // ---- nothing in progress yet ----
        call(get(base + "/current"), YOU, null, 204);
        call(get(base + "/current"), AN, null, 404);   // no access to the set

        // ---- invalid starts ----
        call(post(base), YOU, Map.of("questions", List.of()), 400);
        call(post(base), YOU, Map.of("questions", List.of(item(UUID.randomUUID().toString(), "choice", null, null))), 400);
        call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "mc", "k2a", null))), 400);   // CHOICE asked as mc

        // ---- start: the test's order is kept ----
        Map<String, Object> settings = Map.of("shuffleQ", true, "count", 3);
        JsonNode t = call(post(base), YOU, Map.of("settings", settings, "questions", List.of(
                item(q.get(2), "choice", null, null), item(q.get(0), "choice", null, null), item(q.get(1), "choice", null, null))), 201);
        String tid = t.at("/test/id").asText();
        assertThat(t.at("/test/status").asText()).isEqualTo("IN_PROGRESS");
        assertThat(t.at("/test/totalQuestions").asInt()).isEqualTo(3);
        assertThat(t.at("/test/settings/shuffleQ").asBoolean()).isTrue();
        assertThat(t.at("/answers/0/questionId").asText()).isEqualTo(q.get(2));

        // ---- save while doing it: answers, question on screen, time (never goes down) ----
        call(patch(base + "/" + tid), YOU, Map.of("currentIndex", 1, "durationMs", 400,
                "answers", List.of(ans(0, List.of("o1")), ans(1, List.of("o2")))), 204);
        call(patch(base + "/" + tid), YOU, Map.of("currentIndex", 2, "durationMs", 100, "answers", List.of(ans(1, List.of()))), 204);
        call(patch(base + "/" + tid), YOU, Map.of("answers", List.of(ans(5, "x"))), 400);   // no such position
        call(patch(base + "/" + tid), YOU, Map.of("answers", List.of(ans(0, "o1"))), 400);  // choice answer is a list
        call(patch(base + "/" + tid), AN, Map.of("currentIndex", 0), 404);

        JsonNode cur = call(get(base + "/current"), YOU, null, 200);
        assertThat(cur.at("/test/id").asText()).isEqualTo(tid);
        assertThat(cur.at("/test/currentIndex").asInt()).isEqualTo(2);
        assertThat(cur.at("/test/answeredCount").asInt()).isEqualTo(1);          // the emptied answer is blank again
        assertThat(cur.at("/test/durationMs").asLong()).isBetween(0L, 400L);   // max kept, capped by the real time
        assertThat(cur.at("/answers/0/answer/0").asText()).isEqualTo("o1");
        assertThat(cur.at("/answers/1/answer").isNull()).isTrue();

        // ---- hand in: graded on the server, blank = wrong, the study progress is untouched ----
        JsonNode done = call(post(base + "/" + tid + "/submit"), YOU, Map.of("answers", List.of(ans(2, List.of("o1")))), 200);
        assertThat(done.at("/test/status").asText()).isEqualTo("SUBMITTED");
        assertThat(done.at("/test/answeredCount").asInt()).isEqualTo(2);
        assertThat(done.at("/test/correctCount").asInt()).isEqualTo(1);   // Q3 right, Q1 blank, Q2 picked o1 (wrong)
        assertThat(done.at("/answers/0/isCorrect").asBoolean()).isTrue();
        assertThat(done.at("/answers/1/isCorrect").asBoolean()).isFalse();
        assertThat(done.at("/answers/2/isCorrect").asBoolean()).isFalse();
        assertThat(call(get("/api/sets/" + sid), YOU, null, 200).get("progress").size()).isZero();

        call(patch(base + "/" + tid), YOU, Map.of("currentIndex", 0), 409);
        call(post(base + "/" + tid + "/submit"), YOU, null, 409);
        call(get(base + "/current"), YOU, null, 204);

        // ---- history ----
        JsonNode hist = call(get(base), YOU, null, 200);
        assertThat(hist.size()).isEqualTo(1);
        assertThat(hist.at("/0/correctCount").asInt()).isEqualTo(1);
        assertThat(call(get(base + "/" + tid), YOU, null, 200).at("/answers").size()).isEqualTo(3);
        call(get(base + "/" + tid), AN, null, 404);

        // ---- a new start replaces the test in progress; cancelling deletes it ----
        String a = call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "choice", null, null))), 201).at("/test/id").asText();
        String b = call(post(base), YOU, Map.of("questions", List.of(item(q.get(1), "choice", null, null))), 201).at("/test/id").asText();
        call(get(base + "/" + a), YOU, null, 404);
        assertThat(call(get(base + "/current"), YOU, null, 200).at("/test/id").asText()).isEqualTo(b);
        call(delete(base + "/" + b), YOU, null, 204);
        call(get(base + "/current"), YOU, null, 204);

        // ---- only the latest max-tests-per-set (2) handed-in tests are kept ----
        for (int i = 0; i < 2; i++) {
            String x = call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "choice", null, null))), 201).at("/test/id").asText();
            call(post(base + "/" + x + "/submit"), YOU, null, 200);
        }
        assertThat(call(get(base), YOU, null, 200).size()).isEqualTo(2);
        call(get(base + "/" + tid), YOU, null, 404);   // the oldest one went

        // ---- delete from history (a selection / all); others' ids and tests in progress are ignored ----
        List<String> handed = call(get(base), YOU, null, 200).findValuesAsText("id");
        String inProgress = call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "choice", null, null))), 201).at("/test/id").asText();
        call(post(base + "/delete"), AN, handed, 404);                         // no access to the set
        assertThat(call(post(base + "/delete"), YOU, List.of(handed.get(0), inProgress), 200).at("/deleted").asInt()).isEqualTo(1);
        assertThat(call(get(base), YOU, null, 200).findValuesAsText("id")).containsExactly(handed.get(1));
        assertThat(call(get(base + "/current"), YOU, null, 200).at("/test/id").asText()).isEqualTo(inProgress);
        assertThat(call(post(base + "/delete"), YOU, handed, 200).at("/deleted").asInt()).isEqualTo(1);
        assertThat(call(get(base), YOU, null, 200).size()).isZero();

        // ---- deleting the set deletes its tests ----
        call(delete("/api/sets/" + sid), YOU, null, 204);
        call(get(base), YOU, null, 404);
    }

    @Test
    void cardTest() throws Exception {
        JsonNode set = call(post("/api/sets"), YOU, Map.of("name", "Từ vựng", "questions",
                List.of(card("dog", "chó"), card("cat", "mèo"), card("bird", "chim"), card("fish", "cá"))), 201);
        String sid = set.get("id").asText();
        List<String> q = ids(set);
        String base = "/api/sets/" + sid + "/tests";

        call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "choice", null, null))), 400);   // a card is not CHOICE
        call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "mc", null, null))), 400);       // dir needed
        call(post(base), YOU, Map.of("questions", List.of(item(q.get(0), "tf", "k2a", null))), 400);      // truth needed

        String tid = call(post(base), YOU, Map.of("questions", List.of(
                item(q.get(0), "mc", "k2a", null), item(q.get(1), "mc", "a2k", null), item(q.get(2), "tf", "k2a", false),
                item(q.get(3), "written", "k2a", null))), 201).at("/test/id").asText();

        call(patch(base + "/" + tid), YOU, Map.of("answers", List.of(ans(0, "not-a-uuid"))), 400);
        JsonNode done = call(post(base + "/" + tid + "/submit"), YOU, Map.of("durationMs", 5, "answers", Arrays.asList(
                ans(0, q.get(0)),          // its own card: right
                ans(1, q.get(2)),          // another card: wrong
                ans(2, false),             // the shown answer is not the real one, "Sai": right
                Map.of("position", 3, "answer", "ca", "correct", false))), 200);
        assertThat(done.at("/test/correctCount").asInt()).isEqualTo(2);
        assertThat(done.at("/answers/3/isCorrect").asBoolean()).isFalse();

        // "Tính là đúng": typed answers only
        call(put(base + "/" + tid + "/answers/0/accept"), YOU, null, 400);
        JsonNode ok = call(put(base + "/" + tid + "/answers/3/accept"), YOU, null, 200);
        assertThat(ok.at("/test/correctCount").asInt()).isEqualTo(3);
        assertThat(ok.at("/answers/3/isCorrect").asBoolean()).isTrue();
        assertThat(call(put(base + "/" + tid + "/answers/3/accept"), YOU, null, 200).at("/test/correctCount").asInt()).isEqualTo(3);
        assertThat(call(get("/api/sets/" + sid), YOU, null, 200).get("progress").size()).isZero();
    }

    @Test
    void subsetTest() throws Exception {
        JsonNode set = call(post("/api/sets"), YOU, Map.of("name", "MLN", "kind", "QUIZ", "questions",
                List.of(choice("Q1", "o1"), choice("Q2", "o1"))), 201);
        List<String> q = ids(set);
        JsonNode sub = call(post("/api/sets/" + set.get("id").asText() + "/subsets"), YOU,
                Map.of("name", "Câu sai", "questionIds", List.of(q.get(1))), 201);
        String subId = sub.get("id").asText();
        String item = sub.at("/questions/0/id").asText();
        String base = "/api/subsets/" + subId + "/tests";

        call(post(base), YOU, Map.of("questions", List.of(item(q.get(1), "choice", null, null))), 400);   // ids are item ids
        String tid = call(post(base), YOU, Map.of("questions", List.of(item(item, "choice", null, null))), 201).at("/test/id").asText();
        call(post(base), AN, Map.of("questions", List.of(item(item, "choice", null, null))), 404);
        JsonNode done = call(post(base + "/" + tid + "/submit"), YOU, Map.of("answers", List.of(ans(0, List.of("o1")))), 200);
        assertThat(done.at("/test/correctCount").asInt()).isEqualTo(1);
        assertThat(call(get("/api/sets/" + set.get("id").asText() + "/tests"), YOU, null, 200).size()).isZero();   // apart from the parent

        call(delete("/api/subsets/" + subId), YOU, null, 204);
        call(get(base), YOU, null, 404);
    }
}
