package com.kai.filetransfer.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.filetransfer.service.NoteService;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "spring.datasource.url=jdbc:h2:mem:my-notes;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
    "app.expiry.redis=false"
})
@AutoConfigureMockMvc
class PersonalNoteApiTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired NoteService expiringNotes;

    private RequestPostProcessor as(String id, String role) {
        return jwt().jwt(j -> j.subject(id).claim("role", role).claim("email", "test@example.com"))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }
    private JsonNode save(String id, RequestPostProcessor user, String title, String content, Long version, int expected) throws Exception {
        var body = new java.util.LinkedHashMap<String, Object>();
        body.put("title", title); body.put("content", content); body.put("version", version);
        String result = mvc.perform(put("/api/my-notes/" + id).with(user).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString();
        return json.readTree(result);
    }

    @Test void onlyVerifiedAccountsCanUseAnyNotebookEndpoint() throws Exception {
        String id = UUID.randomUUID().toString();
        var basic = as(UUID.randomUUID().toString(), "USER");
        mvc.perform(get("/api/my-notes")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/my-notes").with(basic)).andExpect(status().isForbidden());
        mvc.perform(get("/api/my-notes/" + id).with(basic)).andExpect(status().isForbidden());
        save(id, basic, "x", "y", null, 403);
        mvc.perform(delete("/api/my-notes/" + id).param("version", "0").with(basic)).andExpect(status().isForbidden());
        save(id, as(UUID.randomUUID().toString(), "ADMIN"), "Admin note", "Hello", null, 200);
    }

    @Test void namedPermanentNotesSupportEditsIdempotentRetriesAndDeletion() throws Exception {
        String id = UUID.randomUUID().toString();
        var owner = as(UUID.randomUUID().toString(), "VERIFIED_USER");
        JsonNode created = save(id, owner, "  Shopping  ", "Milk\nEggs", null, 200);
        long version = created.get("version").asLong();
        assertThat(created.get("title").asText()).isEqualTo("Shopping");
        assertThat(created.has("expiresAt")).isFalse();
        assertThat(save(id, owner, "Shopping", "Milk\nEggs", null, 200).get("version").asLong()).isEqualTo(version);
        JsonNode updated = save(id, owner, "Shopping", "Milk\nEggs\nBread", version, 200);
        assertThat(updated.get("version").asLong()).isGreaterThan(version);
        expiringNotes.sweep();
        String body = mvc.perform(get("/api/my-notes/" + id).with(owner)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(body).get("content").asText()).isEqualTo("Milk\nEggs\nBread");
        String list = mvc.perform(get("/api/my-notes").with(owner)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(list).size()).isEqualTo(1);
        assertThat(json.readTree(list).get(0).get("preview").asText()).contains("Bread");
        mvc.perform(delete("/api/my-notes/" + id).with(owner).param("version", updated.get("version").asText())).andExpect(status().isNoContent());
        mvc.perform(get("/api/my-notes/" + id).with(owner)).andExpect(status().isNotFound());
        save(id, owner, "Shopping", "stale update", updated.get("version").asLong(), 404);
    }

    @Test void ownershipAndStaleVersionsProtectNotesAcrossDevices() throws Exception {
        String id = UUID.randomUUID().toString();
        var owner = as(UUID.randomUUID().toString(), "VERIFIED_USER");
        var other = as(UUID.randomUUID().toString(), "ADMIN");
        long version = save(id, owner, "Private", "First", null, 200).get("version").asLong();
        mvc.perform(get("/api/my-notes/" + id).with(other)).andExpect(status().isNotFound());
        save(id, other, "Private", "overwrite", version, 404);
        mvc.perform(delete("/api/my-notes/" + id).with(other).param("version", "0")).andExpect(status().isNotFound());
        String others = mvc.perform(get("/api/my-notes").with(other)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(others).size()).isZero();
        save(id, owner, "Private", "Changed on phone", version, 200);
        save(id, owner, "Private", "Stale laptop text", version, 409);
        mvc.perform(delete("/api/my-notes/" + id).with(owner).param("version", Long.toString(version))).andExpect(status().isConflict());
        String result = mvc.perform(get("/api/my-notes/" + id).with(owner)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString();
        assertThat(json.readTree(result).get("content").asText()).isEqualTo("Changed on phone");
    }

    @Test void validatesSizeAndAllowsTitleOnlyOrEmptyContent() throws Exception {
        var owner = as(UUID.randomUUID().toString(), "VERIFIED_USER");
        String id = UUID.randomUUID().toString();
        save(id, owner, "x".repeat(201), "", null, 400);
        save(id, owner, "Title", "x".repeat(100_001), null, 400);
        long version = save(id, owner, "Title only", "", null, 200).get("version").asLong();
        JsonNode updated = save(id, owner, "", "Notes without a title", version, 200);
        assertThat(updated.get("title").asText()).isEqualTo("Ghi chú chưa đặt tên");
    }
}
