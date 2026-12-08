package com.kai.gateway;

import java.net.ServerSocket;

import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

import com.kai.gateway.support.StubService;
import com.kai.gateway.support.TestTokens;

/** Admin status page: every service checked, a stopped one reported as down, ADMIN only. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "management.server.port=0",
        "app.health.timeout=2s",
})
@Import(TestTokens.DecoderConfig.class)
class StatusTest {

    static final StubService USERS = StubService.start("users");
    static final StubService QUIZ = StubService.start("quiz");
    static final StubService MAIL = StubService.start("mail");
    static final ServerSocket POSTGRES = open();

    static ServerSocket open() {
        try {
            return new ServerSocket(0, 5, java.net.InetAddress.getLoopbackAddress());
        } catch (java.io.IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @DynamicPropertySource
    static void targets(DynamicPropertyRegistry r) {
        r.add("app.targets.user-service", USERS::url);
        r.add("app.targets.study-quiz-api", QUIZ::url);
        r.add("app.targets.file-transfer", StubService::deadUrl);
        r.add("app.targets.pdf-tools", StubService::deadUrl);
        r.add("app.targets.japanese", StubService::deadUrl);
        r.add("app.health.mail-service", MAIL::url);
        r.add("app.health.postgres", () -> "127.0.0.1:" + POSTGRES.getLocalPort());
        r.add("app.auth.jwks-url", () -> "http://127.0.0.1:9/khong-dung");
    }

    @AfterAll
    static void stop() throws Exception {
        USERS.close();
        QUIZ.close();
        MAIL.close();
        POSTGRES.close();
    }

    @Autowired
    WebTestClient web;

    @Test
    void reportsEveryServiceUpOrDown() {
        web.get().uri("/gateway/api/admin/status")
                .headers(h -> h.setBearerAuth(TestTokens.token("admin-1", "ADMIN")))
                .exchange()
                .expectStatus().isOk()
                .expectBody()
                .jsonPath("$.services.length()").isEqualTo(7)
                .jsonPath("$.services[?(@.id=='user-service')].up").isEqualTo(true)
                .jsonPath("$.services[?(@.id=='study-quiz')].up").isEqualTo(true)
                .jsonPath("$.services[?(@.id=='mail-service')].up").isEqualTo(true)
                .jsonPath("$.services[?(@.id=='postgres')].up").isEqualTo(true)
                .jsonPath("$.services[?(@.id=='file-transfer')].up").isEqualTo(false)
                .jsonPath("$.services[?(@.id=='pdf-tools')].up").isEqualTo(false)
                .jsonPath("$.services[?(@.id=='japanese')].up").isEqualTo(false)
                .jsonPath("$.gateway.uptimeSeconds").exists()
                // Only names: no internal addresses in the answer
                .jsonPath("$.services[0].target").doesNotExist();
    }

    @Test
    void adminOnly() {
        web.get().uri("/gateway/api/admin/status").exchange().expectStatus().isUnauthorized();
        web.get().uri("/gateway/api/admin/status")
                .headers(h -> h.setBearerAuth(TestTokens.token("user-1", "USER")))
                .exchange().expectStatus().isForbidden();
    }
}
