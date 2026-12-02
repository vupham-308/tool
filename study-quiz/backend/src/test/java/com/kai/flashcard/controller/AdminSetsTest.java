package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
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
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.flashcard.service.UserDirectory;

/** Admin sees every user's sets (list + questions), read-only: editing / deleting someone else's set is still refused. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-admin-sets;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
})
@AutoConfigureMockMvc
@DirtiesContext
class AdminSetsTest {

    @MockitoBean
    UserDirectory directory;

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private static RequestPostProcessor as(String sub, String email, String role) {
        return jwt().jwt(j -> j.subject(sub).claim("email", email).claim("role", role))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    private JsonNode call(MockHttpServletRequestBuilder req, RequestPostProcessor who, Object body, int expect) throws Exception {
        if (who != null) req.with(who);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    @Test
    void adminReadsEverySetButCannotEdit() throws Exception {
        RequestPostProcessor an = as(UUID.randomUUID().toString(), "an@test.vn", "USER");
        RequestPostProcessor binh = as(UUID.randomUUID().toString(), "binh@test.vn", "VERIFIED_USER");
        RequestPostProcessor admin = as(UUID.randomUUID().toString(), "admin@test.vn", "ADMIN");

        JsonNode s1 = call(post("/api/sets"), an, Map.of("name", "MLN111 của An", "kind", "QUIZ", "questions", List.of(
                Map.of("type", "CHOICE", "prompt", "Câu 1?", "correct", List.of("o1"),
                        "options", List.of(Map.of("id", "o1", "text", "A"), Map.of("id", "o2", "text", "B"))))), 201);
        call(post("/api/sets"), binh, Map.of("name", "Từ vựng của Bình", "questions", List.of(
                Map.of("type", "FLASHCARD", "prompt", "Deadline", "answer", "Hạn chót"))), 201);
        String id = s1.get("id").asText();

        // Only ADMIN
        call(get("/api/admin/sets"), null, null, 401);
        call(get("/api/admin/sets"), an, null, 403);
        call(get("/api/admin/sets/" + id), binh, null, 403);

        // Every user's sets, filter by name or owner email
        JsonNode all = call(get("/api/admin/sets"), admin, null, 200);
        assertThat(all.get("total").asLong()).isEqualTo(2);
        assertThat(call(get("/api/admin/sets").param("q", "BINH@"), admin, null, 200).at("/items/0/name").asText()).isEqualTo("Từ vựng của Bình");
        assertThat(call(get("/api/admin/sets").param("q", "mln111"), admin, null, 200).at("/items/0/ownerEmail").asText()).isEqualTo("an@test.vn");

        // One set with its questions, no progress
        JsonNode d = call(get("/api/admin/sets/" + id), admin, null, 200);
        assertThat(d.at("/set/name").asText()).isEqualTo("MLN111 của An");
        assertThat(d.at("/questions/0/prompt").asText()).isEqualTo("Câu 1?");
        assertThat(d.has("progress")).isFalse();
        call(get("/api/admin/sets/" + UUID.randomUUID()), admin, null, 404);

        // Read-only: the admin cannot change, delete or study-write someone else's set through the normal API
        call(put("/api/sets/" + id), admin, Map.of("name", "Sửa trộm", "version", s1.get("version").asLong(), "questions", List.of()), 404);
        call(delete("/api/sets/" + id), admin, null, 404);
        call(get("/api/sets/" + id), admin, null, 404);
        assertThat(call(get("/api/sets/" + id), an, null, 200).get("name").asText()).isEqualTo("MLN111 của An");
    }
}
