package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.http.HttpStatus;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.UserDirectory;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Groups of sets: library, members, studying through a shared group, and the "never re-share" rule. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-groups;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
})
@AutoConfigureMockMvc
@DirtiesContext
class CollectionApiIntegrationTest {

    private static final String YOU = UUID.randomUUID().toString();
    private static final String AN = UUID.randomUUID().toString();
    private static final String MINH = UUID.randomUUID().toString();
    private static final Map<String, String> EMAILS = Map.of(YOU, "you@test.vn", AN, "an@test.vn", MINH, "minh@test.vn");

    /** user-service is not running in tests: every email has an account except ghost@test.vn. */
    @MockitoBean
    UserDirectory directory;

    @BeforeEach
    void accounts() {
        doThrow(new ApiException(HttpStatus.BAD_REQUEST, "No account uses this email."))
                .when(directory).requireAccount("ghost@test.vn");
    }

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

    private String quiz(String user, String name) throws Exception {
        Map<String, Object> q = Map.of("type", "CHOICE", "prompt", name + "?", "correct", List.of("o1"),
                "options", List.of(Map.of("id", "o1", "text", "A"), Map.of("id", "o2", "text", "B")));
        return call(post("/api/sets"), user, Map.of("name", name, "kind", "QUIZ", "questions", List.of(q)), 201).get("id").asText();
    }

    private static List<String> ids(JsonNode arr) {
        List<String> out = new ArrayList<>();
        arr.forEach(n -> out.add(n.isTextual() ? n.asText() : n.get("id").asText()));
        return out;
    }

    private JsonNode group(String user, String id) throws Exception {
        for (JsonNode g : call(get("/api/collections"), user, null, 200)) if (g.get("id").asText().equals(id)) return g;
        return null;
    }

    @Test
    void groups() throws Exception {
        // ---- my sets, one set An shares with me, one flashcard set ----
        String fa = quiz(YOU, "PRM393 FA26");
        String su = quiz(YOU, "PRM393 SU26");
        String ans = quiz(AN, "MLN111 của An");
        call(post("/api/sets/" + ans + "/shares"), AN, Map.of("email", "you@test.vn", "permission", "VIEW"), 200);
        String cards = call(post("/api/sets"), YOU, Map.of("name", "Từ vựng", "questions", List.of()), 201).get("id").asText();

        // ---- create a group, add sets in order (a set can be in many groups) ----
        JsonNode g = call(post("/api/collections"), YOU, Map.of("name", " PRM393 – Tất cả đề ", "kind", "quiz"), 201);
        String gid = g.get("id").asText();
        assertThat(g.get("name").asText()).isEqualTo("PRM393 – Tất cả đề");
        assertThat(g.get("kind").asText()).isEqualTo("QUIZ");
        assertThat(g.get("role").asText()).isEqualTo("OWNER");
        JsonNode withSets = call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(su, fa, ans, fa)), 200);
        assertThat(ids(withSets.get("setIds"))).containsExactly(su, fa, ans);   // duplicates dropped, order kept
        String other = call(post("/api/collections"), YOU, Map.of("name", "Ôn cuối kỳ", "kind", "QUIZ"), 201).get("id").asText();
        call(put("/api/collections/" + other + "/sets"), YOU, Map.of("setIds", List.of(fa)), 200);
        assertThat(ids(group(YOU, other).get("setIds"))).containsExactly(fa);

        // ---- only sets I can open, of the group's kind ----
        String hidden = quiz(MINH, "Bộ riêng của Minh");
        call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(hidden)), 404);
        call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(cards)), 400);

        // ---- only the owner changes the group; strangers get 404 ----
        call(patch("/api/collections/" + gid), YOU, Map.of("name", "PRM393 – Tất cả"), 200);
        call(patch("/api/collections/" + gid), MINH, Map.of("name", "x"), 404);
        assertThat(call(get("/api/collections"), MINH, null, 200).size()).isZero();

        // ---- share the group with Minh: my sets open for Minh, An's set does NOT (no re-sharing) ----
        call(post("/api/collections/" + gid + "/shares"), YOU, Map.of("email", "minh@test.vn", "permission", "VIEW"), 200);
        call(post("/api/collections/" + gid + "/shares"), YOU, Map.of("email", "you@test.vn", "permission", "VIEW"), 400);
        call(post("/api/collections/" + gid + "/shares"), YOU, Map.of("email", "ghost@test.vn", "permission", "VIEW"), 400);
        JsonNode seen = group(MINH, gid);
        assertThat(seen.get("role").asText()).isEqualTo("VIEWER");
        assertThat(ids(seen.get("setIds"))).containsExactly(su, fa, ans);   // listed; the UI shows An's set as locked
        List<String> minhSets = ids(call(get("/api/sets"), MINH, null, 200));
        assertThat(minhSets).contains(su, fa, hidden).doesNotContain(ans);
        assertThat(call(get("/api/sets/" + fa), MINH, null, 200).get("role").asText()).isEqualTo("VIEWER");
        call(get("/api/sets/" + ans), MINH, null, 404);
        call(put("/api/sets/" + fa), MINH, Map.of("name", "x", "version", 0, "questions", List.of()), 403);   // VIEW only
        call(patch("/api/collections/" + gid), MINH, Map.of("name", "x"), 403);
        call(put("/api/collections/" + gid + "/sets"), MINH, Map.of("setIds", List.of()), 403);

        // ---- Minh studies through the group: progress is saved on the original set ----
        String qid = call(get("/api/sets/" + fa), MINH, null, 200).at("/questions/0/id").asText();
        call(put("/api/sets/" + fa + "/progress"), MINH, List.of(Map.of("questionId", qid, "selected", List.of("o1"))), 204);
        assertThat(call(get("/api/sets/" + fa), MINH, null, 200).at("/progress/" + qid + "/isCorrect").asBoolean()).isTrue();

        // ---- EDIT through the group; the strongest of direct share and group wins ----
        call(post("/api/sets/" + fa + "/shares"), YOU, Map.of("email", "minh@test.vn", "permission", "VIEW"), 200);
        String shareId = ids(call(get("/api/collections/" + gid + "/shares"), YOU, null, 200)).get(0);
        call(patch("/api/collections/" + gid + "/shares/" + shareId), YOU, Map.of("permission", "EDIT"), 200);
        JsonNode faForMinh = call(get("/api/sets/" + fa), MINH, null, 200);
        assertThat(faForMinh.get("role").asText()).isEqualTo("EDITOR");
        call(put("/api/sets/" + fa), MINH, Map.of("name", "PRM393 FA26 (Minh sửa)", "version", faForMinh.get("version").asLong(),
                "questions", List.of()), 200);

        // ---- a set added later shows up; a set removed disappears (unless shared directly) ----
        String sp = quiz(YOU, "PRM393 SP26");
        call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(su, fa, sp)), 200);
        assertThat(ids(call(get("/api/sets"), MINH, null, 200))).contains(sp);
        call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(fa)), 200);
        call(get("/api/sets/" + su), MINH, null, 404);
        call(get("/api/sets/" + fa), MINH, null, 200);

        // ---- leave a set seen only through the group: must leave the group instead ----
        call(put("/api/collections/" + gid + "/sets"), YOU, Map.of("setIds", List.of(su, fa)), 200);
        call(delete("/api/sets/" + su + "/shares/me"), MINH, null, 400);

        // ---- Minh leaves the group: group sets gone, the directly shared set stays ----
        call(delete("/api/collections/" + gid + "/shares/me"), MINH, null, 204);
        assertThat(group(MINH, gid)).isNull();
        call(get("/api/sets/" + su), MINH, null, 404);
        assertThat(call(get("/api/sets/" + fa), MINH, null, 200).get("role").asText()).isEqualTo("VIEWER");

        // ---- deleting a set removes it from every group; deleting a group keeps its sets ----
        call(delete("/api/sets/" + fa), YOU, null, 204);
        assertThat(ids(group(YOU, gid).get("setIds"))).containsExactly(su);
        assertThat(ids(group(YOU, other).get("setIds"))).isEmpty();
        call(delete("/api/collections/" + gid), YOU, null, 204);
        call(get("/api/sets/" + su), YOU, null, 200);
        assertThat(group(YOU, gid)).isNull();
        call(delete("/api/collections/" + other), MINH, null, 404);
    }
}
