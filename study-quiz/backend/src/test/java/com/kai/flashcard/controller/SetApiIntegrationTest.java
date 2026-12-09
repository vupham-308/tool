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

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-it;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.limits.max-rounds-per-set=2",
})
@AutoConfigureMockMvc
@DirtiesContext
class SetApiIntegrationTest {

    private static final String ALICE = UUID.randomUUID().toString();
    private static final String BOB = UUID.randomUUID().toString();
    // Used by the sharing test
    private static final String OWEN = UUID.randomUUID().toString();
    private static final String VIV = UUID.randomUUID().toString();
    private static final String CAROL = UUID.randomUUID().toString();
    /** A different account with the same email as VIV (e.g. VIV deleted then recreated). */
    private static final String VIV_AGAIN = UUID.randomUUID().toString();
    /** Used by the flags test only. */
    private static final String FLO = UUID.randomUUID().toString();
    private static final Map<String, String> EMAILS = Map.of(FLO, "flo@test.vn", ALICE, "alice@test.vn", BOB, "bob@test.vn",
            OWEN, "owen@test.vn", VIV, "viv@test.vn", CAROL, "carol@test.vn", VIV_AGAIN, "viv@test.vn");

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

    private static Map<String, Object> card(String id, String key, String answer) {
        return id == null ? Map.of("type", "FLASHCARD", "prompt", key, "answer", answer)
                : Map.of("id", id, "type", "FLASHCARD", "prompt", key, "answer", answer);
    }

    private static Map<String, Object> choice(String id, String prompt, List<String> correct) {
        Map<String, Object> m = new java.util.HashMap<>(Map.of(
                "type", "CHOICE", "prompt", prompt, "multi", true, "correct", correct,
                "options", List.of(Map.of("id", "o1", "text", "Hạn chót"), Map.of("id", "o2", "text", "Ngân sách"),
                        Map.of("id", "o3", "text", "Kế hoạch chi tiêu"))));
        if (id != null) m.put("id", id);
        return m;
    }

    private static Map<String, Object> item(String ref, int position, Map<String, Object> question) {
        return ref == null ? Map.of("position", position, "question", question)
                : Map.of("ref", ref, "position", position, "question", question);
    }

    private List<String> prompts(String setId) throws Exception {
        return call(get("/api/sets/" + setId), ALICE, null, 200).get("questions").findValuesAsText("prompt");
    }

    @Test
    void patchSavesOnlyChanges() throws Exception {
        JsonNode s = call(post("/api/sets"), ALICE, Map.of("name", "Patch", "questions", List.of(
                card(null, "A", "1"), card(null, "B", "2"), card(null, "C", "3"), choice(null, "D", List.of("o1")))), 201);
        String id = s.get("id").asText();
        String a = s.at("/questions/0/id").asText();
        String b = s.at("/questions/1/id").asText();
        String c = s.at("/questions/2/id").asText();
        String d = s.at("/questions/3/id").asText();
        long v = s.get("version").asLong();
        // progress on B (text edit keeps it) and on D (answer change resets it)
        call(put("/api/sets/" + id + "/progress"), ALICE, List.of(
                Map.of("questionId", b, "isCorrect", true), Map.of("questionId", d, "selected", List.of("o1"))), 204);

        // wrong version -> 409; nothing sent but the name -> only the name changes
        call(patch("/api/sets/" + id), ALICE, Map.of("version", v + 3, "changed", List.of()), 409);
        JsonNode r = call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "name", "Patch 2"), 200);
        assertThat(r.get("version").asLong()).isGreaterThan(v);
        assertThat(r.get("questions")).isNull();   // the set is not sent back
        v = r.get("version").asLong();
        assertThat(prompts(id)).containsExactly("A", "B", "C", "D");

        // edit B, change D's answer, delete C, insert X at 1 and Y at the end
        r = call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "deleted", List.of(c), "changed", List.of(
                item(null, 2, card(b, "B2", "2")),
                item(null, 3, choice(d, "D", List.of("o2"))),
                item("tmp-x", 1, card(null, "X", "x")),
                item("tmp-y", 5, card(null, "Y", "y")))), 200);
        v = r.get("version").asLong();
        assertThat(r.get("questionCount").asInt()).isEqualTo(5);
        assertThat(r.get("created").findValuesAsText("ref")).containsExactly("tmp-x", "tmp-y");
        String x = r.at("/created/0/id").asText();
        assertThat(prompts(id)).containsExactly("A", "X", "B2", "D", "Y");
        JsonNode prog = call(get("/api/sets/" + id), ALICE, null, 200).get("progress");
        assertThat(prog.has(b)).isTrue();
        assertThat(prog.has(d)).isFalse();

        // moved: the whole order is sent (new ones by ref)
        call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "order", List.of(a, b)), 400);   // incomplete
        r = call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "changed", List.of(item("tmp-z", 0, card(null, "Z", "z"))),
                "order", List.of(d, "tmp-z", a, x, b, r.at("/created/1/id").asText())), 200);
        assertThat(prompts(id)).containsExactly("D", "Z", "A", "X", "B2", "Y");
        v = r.get("version").asLong();

        // a question deleted meanwhile -> 409 (the client reloads); a new question without ref -> 400
        call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "changed", List.of(item(null, 0, card(c, "C", "3")))), 409);
        call(patch("/api/sets/" + id), ALICE, Map.of("version", v, "changed", List.of(item(null, 0, card(null, "N", "n")))), 400);
        call(patch("/api/sets/" + id), BOB, Map.of("version", v, "name", "Hack"), 404);
    }

    @Test
    void fullFlow() throws Exception {
        // ---- signed out: only the sign-in address; every other API (card parsing included) is blocked ----
        call(get("/api/sets"), null, null, 401);
        call(post("/api/flashcards/parse"), null, Map.of("text", "Deadline - Hạn chót\nBudget - Ngân sách"), 401);
        call(post("/api/flashcards/parse"), ALICE, Map.of("text", "Deadline - Hạn chót\nBudget - Ngân sách"), 200);
        call(post("/api/flashcards/import"), ALICE, null, 404); // file uploads are no longer accepted
        assertThat(call(get("/api/config"), null, null, 200).get("authUrl").asText()).isEqualTo("/user-service");

        // ---- create a set: 1 flashcard + 1 multi-answer choice question ----
        JsonNode created = call(post("/api/sets"), ALICE, Map.of("name", " Từ vựng ",
                "questions", List.of(card(null, "Deadline", "Hạn chót"), choice(null, "Budget là gì?", List.of("o3", "o2")))), 201);
        String setId = created.get("id").asText();
        String cardId = created.at("/questions/0/id").asText();
        String choiceId = created.at("/questions/1/id").asText();
        long v0 = created.get("version").asLong();
        assertThat(created.get("name").asText()).isEqualTo("Từ vựng");
        assertThat(created.at("/questions/0/answer").asText()).isEqualTo("Hạn chót");
        assertThat(created.at("/questions/0/options").isMissingNode()).isTrue();
        assertThat(json.convertValue(created.at("/questions/1/correct"), List.class)).containsExactly("o2", "o3");
        assertThat(created.get("progress").size()).isZero();

        // ---- someone else's set = 404 ----
        call(get("/api/sets/" + setId), BOB, null, 404);
        call(put("/api/sets/" + setId + "/progress"), BOB, List.of(), 204); // empty list: no-op
        call(put("/api/sets/" + setId + "/progress"), BOB,
                List.of(Map.of("questionId", cardId, "isCorrect", true)), 404);
        assertThat(call(get("/api/sets"), BOB, null, 200).size()).isZero();

        // ---- batched progress: the server grades CHOICE itself, ignoring the client's isCorrect ----
        call(put("/api/sets/" + setId + "/progress"), ALICE, List.of(
                Map.of("questionId", cardId, "isCorrect", true, "answeredAt", "2026-01-01T10:00:00Z"),
                Map.of("questionId", choiceId, "selected", List.of("o3", "o2"), "isCorrect", false,
                        "answeredAt", "2026-01-01T10:00:05Z"),
                Map.of("questionId", UUID.randomUUID().toString(), "isCorrect", true)), 204); // unknown question: skipped
        JsonNode prog = call(get("/api/sets/" + setId), ALICE, null, 200).get("progress");
        assertThat(prog.at("/" + cardId + "/isCorrect").asBoolean()).isTrue();
        assertThat(prog.at("/" + cardId + "/selected").isMissingNode()).isTrue();
        assertThat(prog.at("/" + choiceId + "/isCorrect").asBoolean()).isTrue();

        // older than the stored entry: skipped; newer (missing an option) -> wrong
        call(put("/api/sets/" + setId + "/progress"), ALICE, List.of(
                Map.of("questionId", choiceId, "selected", List.of("o1"), "answeredAt", "2026-01-01T09:00:00Z")), 204);
        assertThat(call(get("/api/sets/" + setId), ALICE, null, 200).at("/progress/" + choiceId + "/isCorrect").asBoolean()).isTrue();
        call(put("/api/sets/" + setId + "/progress"), ALICE, List.of(
                Map.of("questionId", choiceId, "selected", List.of("o2"), "answeredAt", "2026-01-01T11:00:00Z"),
                Map.of("questionId", cardId, "isCorrect", true, "answeredAt", "2026-01-01T11:00:00Z")), 204);
        prog = call(get("/api/sets/" + setId), ALICE, null, 200).get("progress");
        assertThat(prog.at("/" + choiceId + "/isCorrect").asBoolean()).isFalse();
        assertThat(json.convertValue(prog.at("/" + choiceId + "/selected"), List.class)).containsExactly("o2");

        JsonNode list = call(get("/api/sets"), ALICE, null, 200);
        assertThat(list.at("/0/questionCount").asInt()).isEqualTo(2);
        assertThat(list.at("/0/correctCount").asInt()).isEqualTo(1);
        assertThat(list.at("/0/answeredCount").asInt()).isEqualTo(2);   // right or wrong

        // ---- edit the set: wrong version -> 409 ----
        call(put("/api/sets/" + setId), ALICE, Map.of("name", "X", "version", v0 + 5, "questions", List.of()), 409);

        // only the question text changes -> progress kept; a new question is added
        JsonNode u1 = call(put("/api/sets/" + setId), ALICE, Map.of("name", "Từ vựng 2", "version", v0, "questions", List.of(
                card(cardId, "Deadline", "Hạn chót hoàn thành"),
                choice(choiceId, "Budget nghĩa là gì?", List.of("o2", "o3")),
                card(null, "Invoice", "Hóa đơn"))), 200);
        long v1 = u1.get("version").asLong();
        assertThat(v1).isGreaterThan(v0);
        assertThat(u1.at("/questions/1/id").asText()).isEqualTo(choiceId);
        assertThat(u1.get("progress").has(cardId)).isTrue();
        assertThat(u1.get("progress").has(choiceId)).isTrue();
        call(put("/api/sets/" + setId), ALICE, Map.of("name", "Cũ", "version", v0, "questions", List.of()), 409);

        // correct answer changed -> that question's progress is deleted; flashcard removed from the set -> question and progress deleted
        JsonNode u2 = call(put("/api/sets/" + setId), ALICE, Map.of("name", "Từ vựng 2", "version", v1, "questions", List.of(
                choice(choiceId, "Budget nghĩa là gì?", List.of("o2")),
                card(u1.at("/questions/2/id").asText(), "Invoice", "Hóa đơn"))), 200);
        assertThat(u2.get("questions").size()).isEqualTo(2);
        assertThat(u2.get("progress").size()).isZero();
        assertThat(call(get("/api/sets"), ALICE, null, 200).at("/0/correctCount").asInt()).isZero();
        assertThat(call(get("/api/sets"), ALICE, null, 200).at("/0/answeredCount").asInt()).isZero();

        // ---- validation ----
        JsonNode bad = call(post("/api/sets"), ALICE, Map.of("name", "B", "questions", List.of(
                Map.of("type", "CHOICE", "prompt", "?", "options", List.of(Map.of("id", "o1", "text", "A")), "correct", List.of("o1")))), 400);
        assertThat(bad.get("message").asText()).isEqualTo("Question 1: needs at least 2 options.");
        call(post("/api/sets"), ALICE, Map.of("name", "  ", "questions", List.of()), 400);
        call(post("/api/sets"), ALICE, Map.of("name", "B", "questions", List.of(Map.of("type", "ESSAY", "prompt", "?"))), 400);

        // ---- kind: chosen at creation (default FLASHCARD), kept on edit, shown in the list ----
        assertThat(created.get("kind").asText()).isEqualTo("FLASHCARD");
        Map<String, Object> withTheory = choice(null, "Q?", List.of("o1"));
        withTheory.put("explain", "  Vì o1 đúng. ");
        withTheory.put("theory", "Lý thuyết:\nĐịnh nghĩa ...");
        JsonNode quiz = call(post("/api/sets"), ALICE, Map.of("name", "Quiz", "kind", "quiz",
                "questions", List.of(withTheory, choice(null, "Q2?", List.of("o2")))), 201);
        assertThat(quiz.get("kind").asText()).isEqualTo("QUIZ");
        // explain / theory are optional: trimmed when given, left out of the JSON when not
        assertThat(quiz.at("/questions/0/explain").asText()).isEqualTo("Vì o1 đúng.");
        assertThat(quiz.at("/questions/0/theory").asText()).isEqualTo("Lý thuyết:\nĐịnh nghĩa ...");
        assertThat(quiz.at("/questions/1/theory").isMissingNode()).isTrue();
        assertThat(call(get("/api/sets/" + quiz.get("id").asText()), ALICE, null, 200).at("/questions/0/theory").asText())
                .startsWith("Lý thuyết:");
        Map<String, Object> tooLong = choice(null, "Q?", List.of("o1"));
        tooLong.put("theory", "x".repeat(10_001));
        call(post("/api/sets"), ALICE, Map.of("name", "Q", "kind", "QUIZ", "questions", List.of(tooLong)), 400);
        JsonNode quizEdited = call(put("/api/sets/" + quiz.get("id").asText()), ALICE, Map.of("name", "Quiz 2",
                "version", quiz.get("version").asLong(), "questions", List.of()), 200);
        assertThat(quizEdited.get("kind").asText()).isEqualTo("QUIZ");
        JsonNode listed = call(get("/api/sets"), ALICE, null, 200);
        assertThat(listed.findValuesAsText("kind")).contains("QUIZ", "FLASHCARD");
        call(delete("/api/sets/" + quiz.get("id").asText()), ALICE, null, 204);

        // ---- reset progress: current round goes to history, a new round starts ----
        String rounds = "/api/sets/" + setId + "/rounds";
        assertThat(call(get(rounds), ALICE, null, 200).size()).isZero();
        call(put("/api/sets/" + setId + "/progress"), ALICE,
                List.of(Map.of("questionId", choiceId, "selected", List.of("o2"), "answeredAt", "2026-02-01T08:00:00Z")), 204);
        assertThat(call(get("/api/sets/" + setId), ALICE, null, 200).get("progress").size()).isEqualTo(1);
        call(delete("/api/sets/" + setId + "/progress"), ALICE, null, 204);
        assertThat(call(get("/api/sets/" + setId), ALICE, null, 200).get("progress").size()).isZero();

        JsonNode r1 = call(get(rounds), ALICE, null, 200);
        assertThat(r1.size()).isEqualTo(1);
        assertThat(r1.at("/0/roundNo").asInt()).isEqualTo(1);
        assertThat(r1.at("/0/totalQuestions").asInt()).isEqualTo(2);
        assertThat(r1.at("/0/answeredCount").asInt()).isEqualTo(1);
        assertThat(r1.at("/0/correctCount").asInt()).isEqualTo(1);
        assertThat(r1.at("/0/startedAt").asText()).isEqualTo("2026-02-01T08:00:00Z");
        String round1 = r1.at("/0/id").asText();
        JsonNode d1 = call(get(rounds + "/" + round1), ALICE, null, 200);
        assertThat(d1.at("/progress/" + choiceId + "/isCorrect").asBoolean()).isTrue();
        assertThat(json.convertValue(d1.at("/progress/" + choiceId + "/selected"), List.class)).containsExactly("o2");
        call(get(rounds), BOB, null, 404);                       // someone else's history
        call(get(rounds + "/" + round1), BOB, null, 404);
        call(get(rounds + "/" + UUID.randomUUID()), ALICE, null, 404);

        // reset with no answers yet: no empty round is created
        call(delete("/api/sets/" + setId + "/progress"), ALICE, null, 204);
        assertThat(call(get(rounds), ALICE, null, 200).size()).isEqualTo(1);

        // 2 more rounds -> over the limit of 2 rounds (test) -> round 1, the oldest, is deleted
        for (String pick : List.of("o3", "o2")) {
            call(put("/api/sets/" + setId + "/progress"), ALICE,
                    List.of(Map.of("questionId", choiceId, "selected", List.of(pick))), 204);
            call(delete("/api/sets/" + setId + "/progress"), ALICE, null, 204);
        }
        JsonNode r3 = call(get(rounds), ALICE, null, 200);
        assertThat(r3.size()).isEqualTo(2);
        assertThat(r3.at("/0/roundNo").asInt()).isEqualTo(3);
        assertThat(r3.at("/0/correctCount").asInt()).isEqualTo(1);
        assertThat(r3.at("/1/roundNo").asInt()).isEqualTo(2);
        assertThat(r3.at("/1/correctCount").asInt()).isZero();
        call(get(rounds + "/" + round1), ALICE, null, 404);

        // ?save=false: progress deleted, no round added to history
        call(put("/api/sets/" + setId + "/progress"), ALICE, List.of(Map.of("questionId", choiceId, "selected", List.of("o2"))), 204);
        call(delete("/api/sets/" + setId + "/progress?save=false"), ALICE, null, 204);
        assertThat(call(get("/api/sets/" + setId), ALICE, null, 200).get("progress").size()).isZero();
        assertThat(call(get(rounds), ALICE, null, 200).at("/0/roundNo").asInt()).isEqualTo(3);

        // ---- restore a finished round: the current progress goes to history, that round's answers become current ----
        String round3 = r3.at("/0/id").asText();
        call(put("/api/sets/" + setId + "/progress"), ALICE, List.of(Map.of("questionId", choiceId, "selected", List.of("o3"))), 204);
        JsonNode restored = call(post(rounds + "/" + round3 + "/restore"), ALICE, null, 200);
        assertThat(restored.at("/" + choiceId + "/isCorrect").asBoolean()).isTrue();
        assertThat(call(get("/api/sets/" + setId), ALICE, null, 200).at("/progress/" + choiceId + "/selected/0").asText()).isEqualTo("o2");
        JsonNode r4 = call(get(rounds), ALICE, null, 200);
        assertThat(r4.at("/0/roundNo").asInt()).isEqualTo(4);                 // the o3 progress, saved first
        assertThat(r4.at("/0/correctCount").asInt()).isZero();
        assertThat(r4.at("/1/id").asText()).isEqualTo(round3);                // the restored round stays in history
        // restoring the oldest round when saving the current one trims it: still restored (read before trimming)
        JsonNode again = call(post(rounds + "/" + round3 + "/restore"), ALICE, null, 200);
        assertThat(again.at("/" + choiceId + "/isCorrect").asBoolean()).isTrue();
        call(get(rounds + "/" + round3), ALICE, null, 404);
        call(post(rounds + "/" + round3 + "/restore"), ALICE, null, 404);
        call(post(rounds + "/" + r4.at("/0/id").asText() + "/restore"), BOB, null, 404);

        // ---- delete rounds from history: only the caller's own ----
        List<String> ids = call(get(rounds), ALICE, null, 200).findValuesAsText("id");
        assertThat(ids).hasSize(2);
        call(post(rounds + "/delete"), BOB, ids, 404);                         // no access to the set
        assertThat(call(post(rounds + "/delete"), ALICE, List.of(ids.get(1), UUID.randomUUID()), 200).at("/deleted").asInt()).isEqualTo(1);
        assertThat(call(get(rounds), ALICE, null, 200).findValuesAsText("id")).containsExactly(ids.get(0));
        assertThat(call(post(rounds + "/delete"), ALICE, ids, 200).at("/deleted").asInt()).isEqualTo(1);
        assertThat(call(get(rounds), ALICE, null, 200).size()).isZero();

        // ---- delete the set: history goes too ----
        call(delete("/api/sets/" + setId), BOB, null, 404);
        call(delete("/api/sets/" + setId), ALICE, null, 204);
        call(get("/api/sets/" + setId), ALICE, null, 404);
        call(get(rounds), ALICE, null, 404);
    }

    @Test
    void flags() throws Exception {
        String floSet = call(post("/api/sets"), FLO, Map.of("name", "Flo flags", "questions", List.of(
                card(null, "A", "1"), card(null, "B", "2"), card(null, "C", "3"))), 201).get("id").asText();
        String url = "/api/sets/" + floSet;
        JsonNode d = call(get(url), FLO, null, 200);
        String q1 = d.at("/questions/0/id").asText(), q2 = d.at("/questions/1/id").asText(), q3 = d.at("/questions/2/id").asText();
        assertThat(d.get("flags").size()).isZero();

        call(put(url + "/flags/" + q1), FLO, null, 204);
        call(put(url + "/flags/" + q1), FLO, null, 204);   // idempotent
        call(put(url + "/flags/" + q2), FLO, null, 204);
        call(put(url + "/flags/" + UUID.randomUUID()), FLO, null, 404);   // not a question of this set
        call(put(url + "/flags/" + q1), BOB, null, 404);                    // cannot see the set
        assertThat(json.convertValue(call(get(url), FLO, null, 200).get("flags"), List.class)).containsExactlyInAnyOrder(q1, q2);

        // Resetting progress keeps the flags
        call(delete(url + "/progress"), FLO, null, 204);
        assertThat(call(get(url), FLO, null, 200).get("flags").size()).isEqualTo(2);

        // Unflag, and deleting a question removes its flag
        call(delete(url + "/flags/" + q2), FLO, null, 204);
        call(delete(url + "/flags/" + q2), FLO, null, 204);   // already gone: fine
        JsonNode cur = call(get(url), FLO, null, 200);
        JsonNode saved = call(put(url), FLO, Map.of("name", "Flo flags", "version", cur.get("version").asLong(),
                "questions", List.of(card(q2, "B", "2"), card(q3, "C", "3"))), 200);
        assertThat(saved.get("flags").size()).isZero();
    }

    @Test
    void sharing() throws Exception {
        JsonNode set = call(post("/api/sets"), OWEN, Map.of("name", "Owen set", "questions", List.of(
                card(null, "Deadline", "Hạn chót"), choice(null, "Budget?", List.of("o2")))), 201);
        String id = set.get("id").asText();
        long v = set.get("version").asLong();
        String q1 = set.at("/questions/0/id").asText();
        String q2 = set.at("/questions/1/id").asText();
        String url = "/api/sets/" + id;
        String sharesUrl = url + "/shares";
        assertThat(set.get("role").asText()).isEqualTo("OWNER");
        assertThat(set.get("ownerEmail").asText()).isEqualTo("owen@test.vn");

        // ---- not shared yet: others cannot see it ----
        call(get(url), VIV, null, 404);
        call(post(sharesUrl), VIV, Map.of("email", "carol@test.vn", "permission", "VIEW"), 404);
        // ---- validation ----
        call(post(sharesUrl), OWEN, Map.of("email", "OWEN@test.vn", "permission", "VIEW"), 400);   // oneself
        call(post(sharesUrl), OWEN, Map.of("email", "not-an-email", "permission", "VIEW"), 400);
        call(post(sharesUrl), OWEN, Map.of("email", "viv@test.vn"), 400);                          // missing permission
        call(post(sharesUrl), OWEN, Map.of("email", "viv@test.vn", "permission", "ADMIN"), 400);
        call(post(sharesUrl), OWEN, Map.of("email", "ghost@test.vn", "permission", "VIEW"), 400);   // no such account

        // ---- share VIEW with Viv (uppercase email + spaces) ----
        JsonNode sh = call(post(sharesUrl), OWEN, Map.of("email", "  Viv@Test.vn ", "permission", "VIEW"), 200);
        String shareId = sh.get("id").asText();
        assertThat(sh.get("email").asText()).isEqualTo("viv@test.vn");
        assertThat(sh.get("opened").asBoolean()).isFalse();

        JsonNode vivList = call(get("/api/sets"), VIV, null, 200);
        assertThat(vivList.size()).isEqualTo(1);
        assertThat(vivList.at("/0/role").asText()).isEqualTo("VIEWER");
        assertThat(vivList.at("/0/ownerEmail").asText()).isEqualTo("owen@test.vn");
        assertThat(call(get(sharesUrl), OWEN, null, 200).at("/0/opened").asBoolean()).isTrue();

        // VIEWER: can view / study; cannot edit, manage sharing or delete (403)
        assertThat(call(get(url), VIV, null, 200).get("role").asText()).isEqualTo("VIEWER");
        Map<String, Object> edit = Map.of("name", "Viv edit", "version", v, "questions", List.of(
                card(q1, "Deadline", "Hạn chót"), choice(q2, "Budget?", List.of("o2"))));
        assertThat(call(put(url), VIV, edit, 403).get("message").asText()).isEqualTo("You can only view this set.");
        call(get(sharesUrl), VIV, null, 403);
        call(post(sharesUrl), VIV, Map.of("email", "carol@test.vn", "permission", "VIEW"), 403);
        call(delete(url), VIV, null, 403);

        // ---- progress + history are per person; the owner cannot see Viv's progress ----
        call(put(url + "/progress"), VIV, List.of(Map.of("questionId", q2, "selected", List.of("o2"))), 204);
        call(put(url + "/progress"), OWEN, List.of(Map.of("questionId", q1, "isCorrect", false)), 204);
        JsonNode vivProg = call(get(url), VIV, null, 200).get("progress");
        assertThat(vivProg.has(q2)).isTrue();
        assertThat(vivProg.has(q1)).isFalse();
        JsonNode owenProg = call(get(url), OWEN, null, 200).get("progress");
        assertThat(owenProg.has(q1)).isTrue();
        assertThat(owenProg.has(q2)).isFalse();
        assertThat(call(get("/api/sets"), VIV, null, 200).at("/0/correctCount").asInt()).isEqualTo(1);
        call(delete(url + "/progress"), VIV, null, 204);
        assertThat(call(get(url + "/rounds"), VIV, null, 200).size()).isEqualTo(1);
        assertThat(call(get(url + "/rounds"), OWEN, null, 200).size()).isZero();
        call(put(url + "/progress"), VIV, List.of(Map.of("questionId", q1, "isCorrect", true)), 204);

        // ---- another person, and another account with Viv's email (after Viv opened the set): 404 ----
        call(get(url), CAROL, null, 404);
        call(get(url), VIV_AGAIN, null, 404);
        assertThat(call(get("/api/sets"), VIV_AGAIN, null, 200).size()).isZero();

        // ---- upgrade to EDIT: Viv can edit. Sharing again with the same email = permission change ----
        assertThat(call(patch(sharesUrl + "/" + shareId), OWEN, Map.of("permission", "EDIT"), 200)
                .get("permission").asText()).isEqualTo("EDIT");
        JsonNode edited = call(put(url), VIV, edit, 200);
        assertThat(edited.get("name").asText()).isEqualTo("Viv edit");
        assertThat(edited.get("role").asText()).isEqualTo("EDITOR");
        call(post(sharesUrl), OWEN, Map.of("email", "viv@test.vn", "permission", "VIEW"), 200);
        assertThat(call(get(sharesUrl), OWEN, null, 200).size()).isEqualTo(1);
        call(put(url), VIV, Map.of("name", "x", "version", edited.get("version").asLong(), "questions", List.of()), 403);

        // ---- revoke: Viv loses access, Viv's progress + history are deleted; Owen's stay intact ----
        call(delete(sharesUrl + "/" + shareId), VIV, null, 403);
        call(delete(sharesUrl + "/" + shareId), OWEN, null, 204);
        call(get(url), VIV, null, 404);
        assertThat(call(get(url), OWEN, null, 200).get("progress").has(q1)).isTrue();
        call(post(sharesUrl), OWEN, Map.of("email", "viv@test.vn", "permission", "VIEW"), 200);
        assertThat(call(get(url), VIV, null, 200).get("progress").size()).isZero();
        assertThat(call(get(url + "/rounds"), VIV, null, 200).size()).isZero();

        // ---- Viv leaves the set: Viv's progress is deleted, access lost. The owner cannot "leave" ----
        call(put(url + "/progress"), VIV, List.of(Map.of("questionId", q1, "isCorrect", true)), 204);
        call(delete(sharesUrl + "/me"), OWEN, null, 400);
        call(delete(sharesUrl + "/me"), VIV, null, 204);
        call(get(url), VIV, null, 404);
        assertThat(call(get(sharesUrl), OWEN, null, 200).size()).isZero();

        // ---- delete the set (owner only): shares go with it ----
        call(post(sharesUrl), OWEN, Map.of("email", "carol@test.vn", "permission", "EDIT"), 200);
        call(delete(url), CAROL, null, 403);
        call(delete(url), OWEN, null, 204);
        assertThat(call(get("/api/sets"), CAROL, null, 200).size()).isZero();
    }
}
