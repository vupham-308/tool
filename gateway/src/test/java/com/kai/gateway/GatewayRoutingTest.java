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

/** Routing + token checks at the door, against fake services. A service that is down: DownServiceTest. */
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "app.rate-limit.capacity=100000",
        "app.rate-limit.refill-per-second=100000",
        "management.server.port=0",
})
@Import(TestTokens.DecoderConfig.class)
class GatewayRoutingTest {

    static final StubService QUIZ_API = StubService.start("quiz-api");
    static final StubService USERS = StubService.start("users");
    static final StubService FILES = StubService.start("files");
    static final StubService PDF = StubService.start("pdf");
    static final StubService JP = StubService.start("japanese");

    @DynamicPropertySource
    static void targets(DynamicPropertyRegistry r) {
        r.add("app.targets.study-quiz-api", QUIZ_API::url);
        r.add("app.targets.user-service", USERS::url);
        r.add("app.targets.file-transfer", FILES::url);
        r.add("app.targets.pdf-tools", PDF::url);
        r.add("app.targets.japanese", JP::url);
        r.add("app.auth.jwks-url", () -> "http://127.0.0.1:9/khong-dung");
    }

    @AfterAll
    static void stop() {
        QUIZ_API.close();
        USERS.close();
        FILES.close();
        PDF.close();
        JP.close();
    }

    @Autowired
    WebTestClient web;

    private WebTestClient.ResponseSpec get(String path, String token) {
        return web.get().uri(path)
                .headers(h -> { if (token != null) h.setBearerAuth(token); h.set("X-Real-IP", "10.0.0.1"); })
                .exchange();
    }

    @Test
    void routesAndStripsPrefix() {
        get("/study-quiz/api/flashcards/parse?x=1", TestTokens.token("user-1", "USER")).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("quiz-api")
                .jsonPath("$.path").isEqualTo("/api/flashcards/parse")
                .jsonPath("$.query").isEqualTo("x=1");
        get("/file-transfer/api/config", null).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("files").jsonPath("$.path").isEqualTo("/api/config");
        get("/file-transfer/ws", null).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("files").jsonPath("$.path").isEqualTo("/ws");
        get("/japanese/api/config", null).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("japanese").jsonPath("$.path").isEqualTo("/api/config");
        get("/user-service/.well-known/jwks.json", null).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("users").jsonPath("$.path").isEqualTo("/.well-known/jwks.json");
    }

    @Test
    void keepsBrowserHostAndNginxForwardedHeaders() {
        // Services see the original domain + scheme (the WebSocket Origin check needs this)
        web.get().uri("/file-transfer/ws")
                .headers(h -> { h.set("Host", "toolbox.example"); h.set("X-Forwarded-Proto", "https"); h.set("X-Real-IP", "10.0.0.1"); })
                .exchange()
                .expectStatus().isOk().expectBody()
                .jsonPath("$.host").isEqualTo("toolbox.example")
                .jsonPath("$.proto").isEqualTo("https");
    }

    @Test
    void staticPagesAreNotRouted() {
        // The UI is static files served by nginx; the gateway only receives API calls
        for (String p : new String[] {"/study-quiz/", "/study-quiz/assets/app.js", "/file-transfer/", "/pdf-tools/",
                "/admin/", "/japanese/", "/japanese/data/choukai/index.json", "/pdf-tools", "/file-transfer/wsx", "/answer-sheet/api/answer-sheet"}) {
            get(p, null).expectStatus().isNotFound().expectBody().jsonPath("$.message").isEqualTo("Not found.");
        }
    }

    @Test
    void protectedPathsNeedValidToken() {
        // No token: blocked at the door, never reaches the service
        get("/study-quiz/api/sets", null).expectStatus().isUnauthorized().expectBody()
                .jsonPath("$.message").isEqualTo("Your session is invalid or has expired, please sign in again.");
        get("/file-transfer/api/files", null).expectStatus().isUnauthorized();
        get("/file-transfer/api/jobs", null).expectStatus().isUnauthorized();
        get("/user-service/api/me", null).expectStatus().isUnauthorized();
        // Signed out = only what runs in the browser: every other API needs sign-in too
        get("/study-quiz/api/flashcards/parse", null).expectStatus().isUnauthorized();
        get("/study-quiz/api/collections", null).expectStatus().isUnauthorized();
        get("/study-quiz/api/subsets/x", null).expectStatus().isUnauthorized();
        get("/study-quiz/api/images/x", null).expectStatus().isUnauthorized();
        post("/study-quiz/api/images", null).expectStatus().isUnauthorized();
        get("/japanese/api/words", null).expectStatus().isUnauthorized();
        get("/file-transfer/api/notes", null).expectStatus().isUnauthorized();
        post("/file-transfer/api/files/s/share-token-123", null).expectStatus().isUnauthorized();

        // Valid token: forwarded untouched to the service (which re-verifies it + authorizes)
        String token = TestTokens.token("user-1", "USER");
        get("/study-quiz/api/sets/abc", token).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("quiz-api")
                .jsonPath("$.path").isEqualTo("/api/sets/abc")
                .jsonPath("$.auth").isEqualTo("Bearer " + token);

        // Expired / forged / wrong iss token: 401 even on public paths
        get("/study-quiz/api/sets", TestTokens.expired("user-1", "USER")).expectStatus().isUnauthorized();
        get("/study-quiz/api/sets", TestTokens.forged("user-1", "USER")).expectStatus().isUnauthorized();
        get("/study-quiz/api/sets", TestTokens.wrongIssuer("user-1", "USER")).expectStatus().isUnauthorized();
        get("/study-quiz/api/flashcards/parse", TestTokens.forged("user-1", "USER")).expectStatus().isUnauthorized();
        get("/study-quiz/api/sets", "khong-phai-jwt").expectStatus().isUnauthorized();
    }

    @Test
    void publicPathsPassWithoutToken() {
        get("/file-transfer/api/files/s/share-token-123", null).expectStatus().isOk().expectBody()
                .jsonPath("$.path").isEqualTo("/api/files/s/share-token-123");
        get("/user-service/api/health", null).expectStatus().isOk();
        // Sign-in address of each tool, needed before signing in
        for (String p : new String[] {"/study-quiz/api/config", "/file-transfer/api/config", "/japanese/api/config"}) {
            get(p, null).expectStatus().isOk();
        }
        get("/file-transfer/ws", null).expectStatus().isOk();
        post("/user-service/api/auth/login", null).expectStatus().isOk();
    }

    @Test
    void authEndpointsIgnoreStaleToken() {
        // Token refresh: clients often attach an expired access token -> the gateway ignores it, user-service handles it
        web.post().uri("/user-service/api/auth/refresh")
                .headers(h -> h.setBearerAuth(TestTokens.expired("user-1", "USER")))
                .exchange()
                .expectStatus().isOk().expectBody().jsonPath("$.server").isEqualTo("users")
                .jsonPath("$.path").isEqualTo("/api/auth/refresh");
    }

    @Test
    void adminApisNeedAdminRole() {
        String user = TestTokens.token("user-1", "USER");
        String admin = TestTokens.token("admin-1", "ADMIN");
        get("/user-service/api/admin/users", null).expectStatus().isUnauthorized();
        get("/user-service/api/admin/users", user).expectStatus().isForbidden().expectBody()
                .jsonPath("$.message").isEqualTo("You do not have permission to perform this action.");
        get("/user-service/api/admin/sessions/x", user).expectStatus().isForbidden();
        get("/file-transfer/api/admin/files", user).expectStatus().isForbidden();
        get("/study-quiz/api/admin/stats", user).expectStatus().isForbidden();

        get("/user-service/api/admin/users", admin).expectStatus().isOk().expectBody().jsonPath("$.server").isEqualTo("users");
        get("/study-quiz/api/admin/stats", admin).expectStatus().isOk().expectBody().jsonPath("$.path").isEqualTo("/api/admin/stats");
    }

    private WebTestClient.ResponseSpec post(String path, String token) {
        return web.post().uri(path)
                .headers(h -> {
                    if (token != null) h.setBearerAuth(token);
                    h.set("X-Real-IP", "10.0.0.1");
                    h.set("Cookie", "tb_refresh=secret");
                })
                .exchange();
    }

    @Test
    void pdfToolsNeedSignInAndOnlyAllowedTools() {
        // No token: 401 at the door
        post("/pdf-tools/api/v1/misc/compress-pdf", null).expectStatus().isUnauthorized();

        // Signed in (any role): forwarded to Stirling without the prefix, without the toolbox token
        String token = TestTokens.token("user-1", "USER");
        post("/pdf-tools/api/v1/misc/compress-pdf", token).expectStatus().isOk().expectBody()
                .jsonPath("$.server").isEqualTo("pdf")
                .jsonPath("$.path").isEqualTo("/api/v1/misc/compress-pdf")
                .jsonPath("$.method").isEqualTo("POST")
                .jsonPath("$.auth").isEqualTo("");
        post("/pdf-tools/api/v1/convert/pdf/img", token).expectStatus().isOk().expectBody()
                .jsonPath("$.path").isEqualTo("/api/v1/convert/pdf/img");
        post("/pdf-tools/api/v1/convert/pdf/word", token).expectStatus().isOk();

        // Other Stirling paths / methods are not forwarded
        for (String p : new String[] {"/pdf-tools/api/v1/admin/settings", "/pdf-tools/api/v1/convert/url/pdf",
                "/pdf-tools/api/v1/misc/compress-pdf/x", "/pdf-tools/swagger-ui/index.html",
                "/pdf-tools/api/v1/general/merge-pdfs"}) {
            post(p, token).expectStatus().isNotFound();
        }
        get("/pdf-tools/api/v1/misc/compress-pdf", token).expectStatus().isNotFound();
    }

    @Test
    void unknownPathGivesJson() {
        get("/khong-co", null).expectStatus().isNotFound().expectBody().jsonPath("$.message").isEqualTo("Not found.");
    }
}
