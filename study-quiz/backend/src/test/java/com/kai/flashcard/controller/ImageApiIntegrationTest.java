package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.flashcard.model.QuestionImage;
import com.kai.flashcard.repository.QuestionImageRepository;
import com.kai.flashcard.service.ImageService;
import com.kai.flashcard.service.ImageStorage;
import com.kai.flashcard.service.UserDirectory;

@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:fc-img;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "app.images.max-per-user=4",
        "app.images.max-bytes-per-user=40B",
})
@AutoConfigureMockMvc
@DirtiesContext
class ImageApiIntegrationTest {

    private static final String ALICE = UUID.randomUUID().toString();   // VERIFIED_USER
    private static final String BOB = UUID.randomUUID().toString();     // plain USER
    private static final byte[] PNG = {(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};

    /** In-memory storage instead of R2. */
    static final Map<String, byte[]> STORED = new ConcurrentHashMap<>();

    @TestConfiguration
    static class Storage {
        @Bean
        @Primary
        ImageStorage memoryStorage() {
            return new ImageStorage() {
                public void put(String key, String contentType, byte[] body) { STORED.put(key, body); }
                public void delete(String key) { STORED.remove(key); }
                public String viewUrl(String key, String contentType) { return "https://files.test/" + key; }
            };
        }
    }

    @MockitoBean
    UserDirectory directory;

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @Autowired
    QuestionImageRepository images;

    @Autowired
    ImageService service;

    /** Token of a test account: claim "role" (read by the services) + the matching authority (read by SecurityConfig). */
    private static RequestPostProcessor as(String user) {
        String role = user.equals(ALICE) ? "VERIFIED_USER" : "USER";
        return jwt().jwt(j -> j.subject(user).claim("role", role).claim("email", user + "@test.vn"))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    private String upload(String user, byte[] body, int expect) throws Exception {
        String out = mvc.perform(multipart("/api/images").file(new MockMultipartFile("file", "a.png", "image/png", body)).with(as(user)))
                .andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return expect == 201 ? json.readTree(out).get("ref").asText() : out;
    }

    private JsonNode send(MockHttpServletRequestBuilder req, String user, Object body, int expect) throws Exception {
        String out = mvc.perform(req.with(as(user)).contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body)))
                .andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    private static Map<String, Object> flash(String id, String prompt, String image) {
        Map<String, Object> q = new java.util.HashMap<>(Map.of("type", "FLASHCARD", "prompt", prompt, "answer", "Mèo"));
        if (id != null) q.put("id", id);
        if (image != null) q.put("image", image);
        return q;
    }

    @Test
    void uploadViewUseAndCleanup() throws Exception {
        // Sign-in required to upload, and a verified account
        mvc.perform(multipart("/api/images").file(new MockMultipartFile("file", "a.png", "image/png", PNG)))
                .andExpect(status().isUnauthorized());
        upload(BOB, PNG, 403);
        // Checked by content, not by the claimed type
        assertThat(upload(ALICE, "<svg onload=alert(1)>".getBytes(), 415)).contains("PNG");

        String used = upload(ALICE, PNG, 201);
        String unused = upload(ALICE, PNG, 201);
        assertThat(used).matches("img:[0-9a-f-]{36}");
        UUID usedId = UUID.fromString(used.substring(4));
        assertThat(STORED).containsKey("study-quiz/" + usedId + ".png");

        // The address to show it: signed in only
        mvc.perform(get("/api/images/" + usedId + "/url")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/images/" + usedId + "/url").with(as(BOB))).andExpect(status().isOk())
                .andExpect(jsonPath("$.url").value("https://files.test/study-quiz/" + usedId + ".png"));
        mvc.perform(get("/api/images/" + UUID.randomUUID() + "/url").with(as(BOB))).andExpect(status().isNotFound());

        // A picture-only question (empty prompt) referring to the uploaded image
        JsonNode saved = send(post("/api/sets"), ALICE, Map.of("name", "Ảnh", "questions", List.of(flash(null, "", used))), 201);
        assertThat(saved.at("/questions/0/image").asText()).isEqualTo(used);
        assertThat(saved.at("/questions/0/prompt").asText()).isEmpty();
        // An uploaded image that does not exist is refused
        send(post("/api/sets"), ALICE, Map.of("name", "X", "questions", List.of(flash(null, "Q", "img:" + UUID.randomUUID()))), 400);

        // Limits per account: 4 images, 40 bytes in all (each PNG here is 12 bytes)
        upload(ALICE, PNG, 201);
        assertThat(upload(ALICE, PNG, 409)).contains("MB");

        // Fresh images are kept even when unused
        assertThat(service.cleanup()).isZero();
        // Two days later: the unused ones go, the one used by the question stays
        List<QuestionImage> all = images.findAll();
        images.deleteAll();
        Instant old = Instant.now().minus(2, ChronoUnit.DAYS);
        for (QuestionImage i : all) {
            images.save(new QuestionImage(i.getId(), i.getOwnerId(), i.getStorageKey(), i.getContentType(), i.getBytes(), old));
        }
        assertThat(service.cleanup()).isEqualTo(2);
        assertThat(images.findAll()).extracting(QuestionImage::getId).containsExactly(usedId);
        assertThat(STORED).containsOnlyKeys("study-quiz/" + usedId + ".png");
        assertThat(UUID.fromString(unused.substring(4))).isNotEqualTo(usedId);
    }

    @Test
    void plainUserMakesSetsWithoutPictures() throws Exception {
        // No picture, not even a link
        send(post("/api/sets"), BOB, Map.of("name", "B", "questions", List.of(flash(null, "Q", "https://ex.com/a.png"))), 403);
        JsonNode set = send(post("/api/sets"), BOB, Map.of("name", "B", "questions", List.of(flash(null, "Q", null))), 201);
        String id = set.get("id").asText();
        String q = set.at("/questions/0/id").asText();
        send(put("/api/sets/" + id), BOB, Map.of("name", "B", "version", set.get("version").asLong(),
                "questions", List.of(flash(q, "Q", "https://ex.com/a.png"))), 403);
        send(patch("/api/sets/" + id), BOB, Map.of("version", set.get("version").asLong(), "changed",
                List.of(Map.of("ref", "n1", "position", 1, "question", flash(null, "Q2", "https://ex.com/b.png")))), 403);

        // A set with a picture made by a verified account: a plain USER editor keeps it, may remove it, may not change it
        JsonNode pic = send(post("/api/sets"), ALICE, Map.of("name", "P", "questions", List.of(flash(null, "Q", "https://ex.com/a.png"))), 201);
        String pid = pic.get("id").asText();
        String pq = pic.at("/questions/0/id").asText();
        send(post("/api/sets/" + pid + "/shares"), ALICE, Map.of("email", BOB + "@test.vn", "permission", "EDIT"), 200);
        long v = pic.get("version").asLong();
        JsonNode kept = send(put("/api/sets/" + pid), BOB, Map.of("name", "P2", "version", v,
                "questions", List.of(flash(pq, "Q đã sửa", "https://ex.com/a.png"))), 200);
        assertThat(kept.at("/questions/0/image").asText()).isEqualTo("https://ex.com/a.png");
        send(put("/api/sets/" + pid), BOB, Map.of("name", "P2", "version", kept.get("version").asLong(),
                "questions", List.of(flash(pq, "Q", "https://ex.com/other.png"))), 403);
        JsonNode removed = send(put("/api/sets/" + pid), BOB, Map.of("name", "P2", "version", kept.get("version").asLong(),
                "questions", List.of(flash(pq, "Q", null))), 200);
        assertThat(removed.at("/questions/0/image").isMissingNode()).isTrue();
    }
}
