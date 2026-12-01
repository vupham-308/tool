package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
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

/** Subsets: picked from a parent, content from the parent, their own progress / flags / history, personal. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-subsets;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
})
@AutoConfigureMockMvc
@DirtiesContext
class SubsetApiIntegrationTest {

    private static final String YOU = UUID.randomUUID().toString();
    private static final String AN = UUID.randomUUID().toString();
    private static final Map<String, String> EMAILS = Map.of(YOU, "you@test.vn", AN, "an@test.vn");

    /** user-service is not running in tests: every email counts as an account. */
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

    private static Map<String, Object> choice(String id, String prompt, String correct) {
        Map<String, Object> m = new HashMap<>(Map.of("type", "CHOICE", "prompt", prompt, "correct", List.of(correct),
                "options", List.of(Map.of("id", "o1", "text", "A"), Map.of("id", "o2", "text", "B"))));
        if (id != null) m.put("id", id);
        return m;
    }

    private static List<String> texts(JsonNode arr, String field) {
        List<String> out = new ArrayList<>();
        arr.forEach(n -> out.add(field == null ? n.asText() : n.get(field).asText()));
        return out;
    }

    @Test
    void subsets() throws Exception {
        JsonNode parent = call(post("/api/sets"), YOU, Map.of("name", "MLN111", "kind", "QUIZ", "questions", List.of(
                choice(null, "Q1", "o1"), choice(null, "Q2", "o1"), choice(null, "Q3", "o1"), choice(null, "Q4", "o1"))), 201);
        String pid = parent.get("id").asText();
        List<String> q = texts(parent.get("questions"), "id");
        String other = call(post("/api/sets"), YOU, Map.of("name", "Other", "questions", List.of(choice(null, "X", "o1"))), 201)
                .at("/questions/0/id").asText();

        // ---- validation ----
        call(post("/api/sets/" + pid + "/subsets"), YOU, Map.of("name", "Sai", "questionIds", List.of()), 400);
        call(post("/api/sets/" + pid + "/subsets"), YOU, Map.of("name", "Sai", "questionIds", List.of(q.get(0), other)), 400);
        call(post("/api/sets/" + pid + "/subsets"), AN, Map.of("name", "Sai", "questionIds", List.of(q.get(0))), 404);

        // ---- create: order kept, repeats dropped, content from the parent under the subset's own ids ----
        JsonNode sub = call(post("/api/sets/" + pid + "/subsets"), YOU,
                Map.of("name", "Câu sai", "questionIds", List.of(q.get(2), q.get(0), q.get(2))), 201);
        String sid = sub.get("id").asText();
        assertThat(sub.get("parentId").asText()).isEqualTo(pid);
        assertThat(sub.get("parentName").asText()).isEqualTo("MLN111");
        assertThat(sub.get("kind").asText()).isEqualTo("QUIZ");
        assertThat(texts(sub.get("questions"), "prompt")).containsExactly("Q3", "Q1");
        String i3 = sub.at("/questions/0/id").asText();
        String i1 = sub.at("/questions/1/id").asText();
        assertThat(i3).isNotEqualTo(q.get(2));
        assertThat(sub.at("/sources/" + i3).asText()).isEqualTo(q.get(2));
        assertThat(texts(call(get("/api/sets/" + pid + "/subsets"), YOU, null, 200), "name")).containsExactly("Câu sai");
        // Subsets are not sets: not in the library, not openable as a set
        assertThat(call(get("/api/sets"), YOU, null, 200).size()).isEqualTo(2);
        call(get("/api/sets/" + sid), YOU, null, 404);

        // ---- progress and flags are the subset's own ----
        call(put("/api/subsets/" + sid + "/progress"), YOU, List.of(
                Map.of("questionId", i3, "selected", List.of("o1")),
                Map.of("questionId", q.get(1), "selected", List.of("o1"))), 204);   // a parent id: not in the subset, skipped
        call(put("/api/subsets/" + sid + "/flags/" + i1), YOU, null, 204);
        call(put("/api/subsets/" + sid + "/flags/" + q.get(0)), YOU, null, 404);
        JsonNode d = call(get("/api/subsets/" + sid), YOU, null, 200);
        assertThat(d.at("/progress/" + i3 + "/isCorrect").asBoolean()).isTrue();
        assertThat(d.get("progress").size()).isEqualTo(1);
        assertThat(texts(d.get("flags"), null)).containsExactly(i1);
        JsonNode p = call(get("/api/sets/" + pid), YOU, null, 200);
        assertThat(p.get("progress").size()).isZero();
        assertThat(p.get("flags").size()).isZero();
        assertThat(call(get("/api/sets/" + pid + "/subsets"), YOU, null, 200).at("/0/correct").asLong()).isEqualTo(1);

        // ---- history: reset closes a round of the subset only ----
        call(delete("/api/subsets/" + sid + "/progress"), YOU, null, 204);
        JsonNode rounds = call(get("/api/subsets/" + sid + "/rounds"), YOU, null, 200);
        assertThat(rounds.size()).isEqualTo(1);
        assertThat(rounds.at("/0/totalQuestions").asInt()).isEqualTo(2);
        call(get("/api/subsets/" + sid + "/rounds/" + rounds.at("/0/id").asText()), YOU, null, 200);
        assertThat(call(get("/api/sets/" + pid + "/rounds"), YOU, null, 200).size()).isZero();
        assertThat(call(get("/api/subsets/" + sid), YOU, null, 200).get("flags").size()).isEqualTo(1);   // flags survive

        // ---- change the list: kept questions keep their item (and flag), removed ones lose theirs ----
        call(put("/api/subsets/" + sid + "/progress"), YOU, List.of(Map.of("questionId", i1, "selected", List.of("o2"))), 204);
        JsonNode upd = call(put("/api/subsets/" + sid), YOU, Map.of("name", "Ôn lại", "questionIds", List.of(q.get(0), q.get(3))), 200);
        assertThat(upd.get("name").asText()).isEqualTo("Ôn lại");
        assertThat(upd.at("/questions/0/id").asText()).isEqualTo(i1);
        assertThat(texts(upd.get("questions"), "prompt")).containsExactly("Q1", "Q4");
        assertThat(texts(upd.get("flags"), null)).containsExactly(i1);
        assertThat(upd.at("/progress/" + i1 + "/isCorrect").asBoolean()).isFalse();

        // ---- the parent changes: edits show up, a new answer key resets, deleted questions leave ----
        long v = p.get("version").asLong();
        call(put("/api/sets/" + pid), YOU, Map.of("name", "MLN111", "version", v, "questions", List.of(
                choice(q.get(0), "Q1 (sửa)", "o2"), choice(q.get(1), "Q2", "o1"), choice(q.get(2), "Q3", "o1"))), 200);
        JsonNode after = call(get("/api/subsets/" + sid), YOU, null, 200);
        assertThat(texts(after.get("questions"), "prompt")).containsExactly("Q1 (sửa)");
        assertThat(after.get("progress").size()).isZero();

        // ---- personal: someone with access to the parent has their own subsets, cannot see mine ----
        call(post("/api/sets/" + pid + "/shares"), YOU, Map.of("email", "an@test.vn", "permission", "VIEW"), 200);
        call(get("/api/subsets/" + sid), AN, null, 404);
        assertThat(call(get("/api/sets/" + pid + "/subsets"), AN, null, 200).size()).isZero();
        String anSub = call(post("/api/sets/" + pid + "/subsets"), AN, Map.of("name", "Của An", "questionIds", List.of(q.get(1))), 201)
                .get("id").asText();
        call(get("/api/subsets/" + anSub), YOU, null, 404);
        // An leaves the parent: An's subsets go with it
        call(delete("/api/sets/" + pid + "/shares/me"), AN, null, 204);
        call(post("/api/sets/" + pid + "/shares"), YOU, Map.of("email", "an@test.vn", "permission", "VIEW"), 200);
        call(get("/api/subsets/" + anSub), AN, null, 404);

        // ---- delete a subset; deleting the parent deletes the rest ----
        String extra = call(post("/api/sets/" + pid + "/subsets"), YOU, Map.of("name", "Phụ", "questionIds", List.of(q.get(1))), 201)
                .get("id").asText();
        call(delete("/api/subsets/" + extra), AN, null, 404);
        call(delete("/api/subsets/" + extra), YOU, null, 204);
        call(get("/api/subsets/" + extra), YOU, null, 404);
        call(delete("/api/sets/" + pid), YOU, null, 204);
        call(get("/api/subsets/" + sid), YOU, null, 404);
        call(get("/api/subsets/" + sid + "/rounds"), YOU, null, 404);
    }
}
