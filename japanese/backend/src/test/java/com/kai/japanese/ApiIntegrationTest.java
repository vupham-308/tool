package com.kai.japanese;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.japanese.model.AnswerKey;
import com.kai.japanese.repository.AnswerKeyRepository;

/** Media links and progress through the HTTP API (H2 in memory, tokens mocked). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:jp;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.storage.account-id=acc123",
        "app.storage.bucket=kai-files",
        "app.storage.access-key-id=AKTEST",
        "app.storage.secret-access-key=secret",
        "app.limits.max-attempts-per-section=3",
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
        assertThat(r.get("ok").asInt()).isEqualTo(3);
        assertThat(r.get("all").asInt()).isEqualTo(3);
        assertThat(r.get("items").get(0).isNull()).isTrue();
        assertThat(r.get("items").get(2).get(0).get("answer").asText()).isEqualTo("{大学|だいがく}の{食堂|しょくどう}");
        assertThat(r.get("items").get(2).get(1).isNull()).isTrue();

        r = call(post(url), YOU, Map.of("picks", Map.of("1", Map.of("0", "a", "1", "良くない"))), 200);
        assertThat(r.get("ok").asInt()).isZero();
        assertThat(r.get("items").get(1).get(0).get("answer").asText()).isEqualTo("b");
        assertThat(r.get("items").get(1).get(1).get("right").asBoolean()).isFalse();

        // a checked save gets the server's score, whatever the browser says ("よくない" is the second alternative)
        JsonNode saved = call(put("/api/progress/choukai/28/2"), THIRD,
                Map.of("picks", Map.of("1", Map.of("0", "b", "1", "よくない")), "checked", true, "ok", 3, "all", 3), 200);
        assertThat(saved.get("ok").asInt()).isEqualTo(2);
        assertThat(saved.get("all").asInt()).isEqualTo(3);

        // history: only record = true, at most 3 (test limit), newest first
        for (int i = 0; i < 4; i++) {
            call(post(url), YOU, Map.of("picks", Map.of("1", Map.of("0", i % 2 == 0 ? "a" : "b")), "record", true), 200);
        }
        JsonNode list = call(get("/api/progress/choukai/28/2/attempts"), YOU, null, 200);
        assertThat(list).hasSize(3);
        assertThat(list.get(0).get("ok").asInt()).isEqualTo(1);
        assertThat(list.get(1).get("ok").asInt()).isZero();
        assertThat(call(get("/api/progress/choukai/28/2/attempts"), AN, null, 200)).isEmpty();
        call(post("/api/progress/choukai/28/2/attempts"), YOU, Map.of("picks", Map.of(), "ok", 1, "all", 1), 405);
    }
}
