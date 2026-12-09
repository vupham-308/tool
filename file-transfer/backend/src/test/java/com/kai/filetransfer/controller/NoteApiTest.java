package com.kai.filetransfer.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** "My file" notes: verified accounts only, only their own notes, every device of the account sees them. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:ft-notes;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
})
@AutoConfigureMockMvc
class NoteApiTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private static RequestPostProcessor as(String sub, String role) {
        return jwt().jwt(j -> j.subject(sub).claim("role", role).claim("email", "x@test.vn"))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    private JsonNode call(MockHttpServletRequestBuilder req, RequestPostProcessor who, String body, int expect) throws Exception {
        if (who != null) req.with(who);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(body);
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    @Test
    void notes() throws Exception {
        String me = UUID.randomUUID().toString();
        RequestPostProcessor laptop = as(me, "VERIFIED_USER");
        RequestPostProcessor phone = as(me, "VERIFIED_USER");   // same account, another device
        RequestPostProcessor other = as(UUID.randomUUID().toString(), "ADMIN");

        call(get("/api/notes"), null, null, 401);
        // Plain USER: "My file" notes too (only its own)
        RequestPostProcessor plain = as(UUID.randomUUID().toString(), "USER");
        call(post("/api/notes"), plain, "{\"text\":\"hi\",\"retentionMinutes\":5}", 201);
        assertThat(call(get("/api/notes"), plain, null, 200).size()).isEqualTo(1);
        call(get("/api/jobs"), plain, null, 403);                                             // background jobs: verified only
        call(post("/api/notes"), laptop, "{\"text\":\"  \",\"retentionMinutes\":60}", 400);
        call(post("/api/notes"), laptop, "{\"text\":\"hi\"}", 400);                          // no retention
        call(post("/api/notes"), laptop, "{\"text\":\"hi\",\"retentionMinutes\":999999999}", 400);
        call(post("/api/notes"), laptop, "{\"text\":\"" + "x".repeat(20_001) + "\",\"retentionMinutes\":60}", 400);

        JsonNode n = call(post("/api/notes"), laptop, "{\"text\":\"Wi-Fi: abc123\",\"retentionMinutes\":60}", 201);
        String id = n.get("id").asText();
        assertThat(n.get("expiresAt").asText()).isNotBlank();

        JsonNode fromPhone = call(get("/api/notes"), phone, null, 200);
        assertThat(fromPhone.size()).isEqualTo(1);
        assertThat(fromPhone.at("/0/text").asText()).isEqualTo("Wi-Fi: abc123");
        assertThat(call(get("/api/notes"), other, null, 200).size()).isZero();

        call(patch("/api/notes/" + id), other, "{\"retentionMinutes\":120}", 404);
        call(delete("/api/notes/" + id), other, null, 404);
        assertThat(call(patch("/api/notes/" + id), phone, "{\"retentionMinutes\":120}", 200).get("retentionMinutes").asLong()).isEqualTo(120);
        call(delete("/api/notes/" + id), phone, null, 204);
        assertThat(call(get("/api/notes"), laptop, null, 200).size()).isZero();
    }
}
