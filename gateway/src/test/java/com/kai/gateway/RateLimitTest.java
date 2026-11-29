package com.kai.gateway;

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

/** Limit of 3 requests, almost no refill: the 4th request with the same key gets 429; other keys (IP / user) still pass. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.rate-limit.capacity=3",
        "app.rate-limit.refill-per-second=0.001",
        "management.server.port=0",
})
@Import(TestTokens.DecoderConfig.class)
class RateLimitTest {

    static final StubService ANY = StubService.start("any");

    @DynamicPropertySource
    static void targets(DynamicPropertyRegistry r) {
        for (String t : new String[] {"answer-sheet", "study-quiz-api", "user-service", "file-transfer"}) {
            r.add("app.targets." + t, ANY::url);
        }
        r.add("app.auth.jwks-url", () -> "http://127.0.0.1:9/khong-dung");
    }

    @AfterAll
    static void stop() {
        ANY.close();
    }

    @Autowired
    WebTestClient web;

    private WebTestClient.ResponseSpec call(String ip, String token) {
        return web.get().uri("/study-quiz/api/config")
                .headers(h -> { h.set("X-Real-IP", ip); if (token != null) h.setBearerAuth(token); })
                .exchange();
    }

    @Test
    void limitsPerIpAndPerUser() {
        for (int i = 0; i < 3; i++) call("10.1.1.1", null).expectStatus().isOk();
        call("10.1.1.1", null).expectStatus().isEqualTo(429)
                .expectHeader().valueEquals("Retry-After", "1")
                .expectBody().jsonPath("$.message").isEqualTo("Too many requests. Please slow down and try again in a moment.");
        call("10.1.1.2", null).expectStatus().isOk();   // Different IP: its own key

        // Signed in: counted per user, not per IP (same exhausted IP still passes)
        String token = TestTokens.token("user-9", "USER");
        for (int i = 0; i < 3; i++) call("10.1.1.1", token).expectStatus().isOk();
        call("10.9.9.9", token).expectStatus().isEqualTo(429);   // changing the IP does not get around it
    }
}
