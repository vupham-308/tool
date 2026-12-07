package com.kai.filetransfer.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.filetransfer.model.PdfJob;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.service.FileService;
import com.kai.filetransfer.service.JobMailer;
import com.sun.net.httpserver.HttpServer;

/**
 * Background jobs: the form goes to Stirling-PDF as it is, the result is stored for its owner, a failure is e-mailed.
 * Stirling is a small fake server here; R2 storage (FileService) and mail are mocks.
 */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:ft-jobs;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "app.jobs.per-user=2",
})
@AutoConfigureMockMvc
class JobApiTest {

    private static final String BOUNDARY = "----test1234";
    private static final AtomicReference<String> received = new AtomicReference<>();
    private static final HttpServer stirling = fakeStirling();

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @MockitoBean
    FileService files;

    @MockitoBean
    JobMailer mailer;

    static HttpServer fakeStirling() {
        try {
            HttpServer s = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
            s.createContext("/api/v1/misc/compress-pdf", ex -> {
                received.set(ex.getRequestHeaders().getFirst("Content-Type") + "\n"
                        + new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
                byte[] out = "%PDF-1.7 small".getBytes(StandardCharsets.US_ASCII);
                ex.getResponseHeaders().add("Content-Type", "application/pdf");
                ex.sendResponseHeaders(200, out.length);
                ex.getResponseBody().write(out);
                ex.close();
            });
            s.createContext("/api/v1/misc/repair", ex -> {
                ex.getRequestBody().readAllBytes();
                ex.sendResponseHeaders(500, -1);
                ex.close();
            });
            s.start();
            return s;
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void props(DynamicPropertyRegistry r) {
        r.add("app.jobs.stirling-url", () -> "http://127.0.0.1:" + stirling.getAddress().getPort());
    }

    @AfterAll
    static void stop() {
        stirling.stop(0);
    }

    private static RequestPostProcessor as(String sub, String role) {
        return jwt().jwt(j -> j.subject(sub).claim("role", role).claim("email", "x@test.vn"))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    private static byte[] form() {
        return ("--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"optimizeLevel\"\r\n\r\n3\r\n"
                + "--" + BOUNDARY + "\r\nContent-Disposition: form-data; name=\"fileInput\"; filename=\"a.pdf\"\r\n"
                + "Content-Type: application/pdf\r\n\r\n%PDF-1.4 big\r\n--" + BOUNDARY + "--\r\n").getBytes(StandardCharsets.UTF_8);
    }

    private JsonNode submit(String user, String role, String path, int expect) throws Exception {
        String out = mvc.perform(post("/api/jobs").param("path", path).param("tool", "Nén PDF").param("name", "a_nen")
                        .param("retentionMinutes", "60").with(as(user, role))
                        .contentType("multipart/form-data; boundary=" + BOUNDARY).content(form()))
                .andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    private JsonNode waitFor(String user, String id) throws Exception {
        for (int i = 0; i < 100; i++) {
            JsonNode j = json.readTree(mvc.perform(get("/api/jobs/" + id).with(as(user, "VERIFIED_USER")))
                    .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
            if (!j.get("status").asText().matches("QUEUED|RUNNING")) return j;
            Thread.sleep(50);
        }
        throw new AssertionError("job did not finish");
    }

    private void storageOn() throws Exception {
        when(files.enabled()).thenReturn(true);
        when(files.storeResult(any(), any(), any(), any(Path.class), anyLong())).thenAnswer(inv -> {
            Path p = inv.getArgument(3);
            assertThat(Files.readString(p)).isEqualTo("%PDF-1.7 small");
            FileService.Caller c = inv.getArgument(0);
            return new StoredFile(UUID.randomUUID(), c.id(), c.email(), "files/x", inv.getArgument(1), inv.getArgument(2),
                    Files.size(p), StoredFile.Kind.KEEP, 60L, 5L << 20, 1, null, "t", Instant.now(), Instant.now().plusSeconds(3600));
        });
    }

    @Test
    void jobRunsOnStirlingAndStoresTheResult() throws Exception {
        storageOn();
        String user = UUID.randomUUID().toString();
        JsonNode j = submit(user, "VERIFIED_USER", "misc/compress-pdf", 202);
        JsonNode done = waitFor(user, j.get("id").asText());

        assertThat(done.get("status").asText()).isEqualTo("DONE");
        assertThat(done.get("resultFileId").isNull()).isFalse();
        assertThat(received.get()).startsWith("multipart/form-data; boundary=" + BOUNDARY)
                .contains("name=\"optimizeLevel\"").contains("%PDF-1.4 big");
        verify(files).storeResult(any(), eq("a_nen.pdf"), eq("application/pdf"), any(Path.class), eq(60L));
        verify(mailer, never()).jobFailed(any());
        // finished jobs stay listed
        JsonNode list = json.readTree(mvc.perform(get("/api/jobs").with(as(user, "VERIFIED_USER"))).andReturn().getResponse().getContentAsString());
        assertThat(list).hasSize(1);
    }

    @Test
    void failureIsShownAndMailed() throws Exception {
        storageOn();
        String user = UUID.randomUUID().toString();
        JsonNode j = submit(user, "VERIFIED_USER", "misc/repair", 202);
        JsonNode done = waitFor(user, j.get("id").asText());

        assertThat(done.get("status").asText()).isEqualTo("FAILED");
        assertThat(done.get("error").asText()).contains("mã 500");
        verify(mailer, timeout(2000)).jobFailed(any(PdfJob.class));

        // dismissed: gone from the list
        mvc.perform(delete("/api/jobs/" + j.get("id").asText()).with(as(user, "VERIFIED_USER"))).andExpect(status().isNoContent());
        JsonNode list = json.readTree(mvc.perform(get("/api/jobs").with(as(user, "VERIFIED_USER"))).andReturn().getResponse().getContentAsString());
        assertThat(list).isEmpty();
    }

    @Test
    void onlyVerifiedAccountsKnownToolsAndOwnJobs() throws Exception {
        storageOn();
        String user = UUID.randomUUID().toString();
        submit(user, "USER", "misc/compress-pdf", 403);
        submit(user, "VERIFIED_USER", "../admin", 400);
        submit(user, "VERIFIED_USER", "misc/add-stamp", 400);
        mvc.perform(post("/api/jobs").param("path", "misc/compress-pdf").param("name", "a").param("retentionMinutes", "60"))
                .andExpect(status().isUnauthorized());

        JsonNode j = submit(user, "VERIFIED_USER", "misc/compress-pdf", 202);
        mvc.perform(get("/api/jobs/" + j.get("id").asText()).with(as(UUID.randomUUID().toString(), "VERIFIED_USER")))
                .andExpect(status().isNotFound());
        waitFor(user, j.get("id").asText());
    }

    @Test
    void storageOffMeansNoJobs() throws Exception {
        when(files.enabled()).thenReturn(false);
        submit(UUID.randomUUID().toString(), "VERIFIED_USER", "misc/compress-pdf", 503);
    }
}
