package com.kai.gateway;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.annotation.Import;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.reactive.server.WebTestClient;

import com.kai.gateway.support.StubService;
import com.kai.gateway.support.TestTokens;

/** Every service points to a port nobody listens on: the gateway answers 503 JSON instead of an error page. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "management.server.port=0",
})
@Import(TestTokens.DecoderConfig.class)
class DownServiceTest {

    @DynamicPropertySource
    static void targets(DynamicPropertyRegistry r) {
        for (String t : new String[] {"study-quiz-api", "user-service", "file-transfer", "pdf-tools", "japanese"}) {
            r.add("app.targets." + t, StubService::deadUrl);
        }
        r.add("app.auth.jwks-url", () -> "http://127.0.0.1:9/khong-dung");
    }

    @Autowired
    WebTestClient web;

    @Test
    void downServiceGivesJson() {
        // a public path (no sign-in needed), so the request reaches the routing
        byte[] body = web.get().uri("/file-transfer/api/config").header("X-Real-IP", "10.0.0.1").exchange()
                .expectStatus().isEqualTo(503).expectBody().returnResult().getResponseBody();
        assertThat(new String(body)).contains("temporarily unavailable");
    }
}
