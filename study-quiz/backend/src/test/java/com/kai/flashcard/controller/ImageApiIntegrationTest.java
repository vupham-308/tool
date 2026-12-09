package com.kai.flashcard.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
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
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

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
        "app.images.max-per-user=3",
})
@AutoConfigureMockMvc
@DirtiesContext
class ImageApiIntegrationTest {

    private static final String ALICE = UUID.randomUUID().toString();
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

    private String upload(byte[] body, int expect) throws Exception {
        String out = mvc.perform(multipart("/api/images").file(new MockMultipartFile("file", "a.png", "image/png", body))
                        .with(jwt().jwt(j -> j.subject(ALICE).claim("role", "USER").claim("email", "alice@test.vn"))))
                .andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return expect == 201 ? json.readTree(out).get("ref").asText() : out;
    }

    @Test
    void uploadViewUseAndCleanup() throws Exception {
        // Sign-in required to upload
        mvc.perform(multipart("/api/images").file(new MockMultipartFile("file", "a.png", "image/png", PNG)))
                .andExpect(status().isUnauthorized());
        // Checked by content, not by the claimed type
        assertThat(upload("<svg onload=alert(1)>".getBytes(), 415)).contains("PNG");

        String used = upload(PNG, 201);
        String unused = upload(PNG, 201);
        assertThat(used).matches("img:[0-9a-f-]{36}");
        UUID usedId = UUID.fromString(used.substring(4));
        assertThat(STORED).containsKey("study-quiz/" + usedId + ".png");

        // Viewing is public: redirect to the stored file
        mvc.perform(get("/api/images/" + usedId)).andExpect(status().isFound())
                .andExpect(header().string("Location", "https://files.test/study-quiz/" + usedId + ".png"));
        mvc.perform(get("/api/images/" + UUID.randomUUID())).andExpect(status().isNotFound());

        // A picture-only question (empty prompt) referring to the uploaded image
        Map<String, Object> q = Map.of("type", "FLASHCARD", "prompt", "", "answer", "Mèo", "image", used);
        String set = mvc.perform(post("/api/sets").contentType(MediaType.APPLICATION_JSON)
                        .content(json.writeValueAsString(Map.of("name", "Ảnh", "questions", List.of(q))))
                        .with(jwt().jwt(j -> j.subject(ALICE).claim("role", "USER").claim("email", "alice@test.vn"))))
                .andExpect(status().isCreated()).andReturn().getResponse().getContentAsString();
        JsonNode saved = json.readTree(set).at("/questions/0");
        assertThat(saved.get("image").asText()).isEqualTo(used);
        assertThat(saved.get("prompt").asText()).isEmpty();

        // Limit per account (3): one more fits, the next is refused
        upload(PNG, 201);
        upload(PNG, 409);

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
}
