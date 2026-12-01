package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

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
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.flashcard.service.UserDirectory;

/** GET /api/admin/stats: ADMIN only, counts only (no set names / content leaked). */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-admin;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
})
@AutoConfigureMockMvc
@DirtiesContext
class AdminStatsTest {

    /** user-service is not running in tests: every email counts as an account. */
    @MockitoBean
    UserDirectory directory;

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    /** spring-security-test's jwt() does not run the app's "role" claim converter, so ROLE_* is granted directly. */
    private static RequestPostProcessor as(String sub, String email, String role) {
        return jwt().jwt(j -> j.subject(sub).claim("email", email).claim("role", role))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    @Test
    void statsForAdminOnly() throws Exception {
        String owner = UUID.randomUUID().toString();
        RequestPostProcessor user = as(owner, "owner@test.vn", "USER");
        RequestPostProcessor admin = as(UUID.randomUUID().toString(), "admin@test.vn", "ADMIN");

        mvc.perform(get("/api/admin/stats")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/stats").with(user)).andExpect(status().isForbidden());

        // One set: 1 flashcard + 1 multiple-choice question; shared with 1 person; the owner answered 1 question
        String body = json.writeValueAsString(Map.of("name", "Bo bi mat", "questions", List.of(
                Map.of("type", "FLASHCARD", "prompt", "Noi dung rieng tu", "answer", "x"),
                Map.of("type", "CHOICE", "prompt", "Cau hoi?", "options",
                        List.of(Map.of("id", "o1", "text", "A"), Map.of("id", "o2", "text", "B")), "correct", List.of("o1")))));
        JsonNode set = json.readTree(mvc.perform(post("/api/sets").with(user).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString());
        String setId = set.get("id").asText();
        mvc.perform(post("/api/sets/" + setId + "/shares").with(user).contentType(MediaType.APPLICATION_JSON)
                .content("{\"email\":\"friend@test.vn\",\"permission\":\"VIEW\"}")).andExpect(status().isOk());
        mvc.perform(put("/api/sets/" + setId + "/progress").with(user).contentType(MediaType.APPLICATION_JSON)
                .content("[{\"questionId\":\"" + set.at("/questions/0/id").asText() + "\",\"isCorrect\":true}]"))
                .andExpect(status().isNoContent());

        String out = mvc.perform(get("/api/admin/stats").with(admin)).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        JsonNode s = json.readTree(out);
        assertThat(s.get("sets").asLong()).isEqualTo(1);
        assertThat(s.get("questions").asLong()).isEqualTo(2);
        assertThat(s.get("flashcards").asLong()).isEqualTo(1);
        assertThat(s.get("choiceQuestions").asLong()).isEqualTo(1);
        assertThat(s.get("owners").asLong()).isEqualTo(1);
        assertThat(s.get("learners").asLong()).isEqualTo(1);
        assertThat(s.get("shares").asLong()).isEqualTo(1);
        assertThat(s.get("openedShares").asLong()).isZero();
        assertThat(s.get("progressEntries").asLong()).isEqualTo(1);
        assertThat(s.get("finishedRounds").asLong()).isZero();
        // No user content leaked
        assertThat(out).doesNotContain("Bo bi mat").doesNotContain("Noi dung rieng tu").doesNotContain("owner@test.vn");
    }
}
