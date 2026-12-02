package com.kai.users.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Map;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;

import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Runs the real flow on in-memory H2 (no PostgreSQL needed):  mvn test */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:users-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "app.jwt.key-file=target/test-jwt-private.pem",
        "app.admin.email=Admin@Test.vn",
        "app.admin.password=admin-pass-123",
        "app.max-login-fails=3",
        "app.session.max-per-user=3",
})
@AutoConfigureMockMvc
@DirtiesContext
class UserApiIntegrationTest {

    private static final String IPHONE =
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private JsonNode call(MockHttpServletRequestBuilder req, Object body, String token, int expectStatus) throws Exception {
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        if (token != null) req.header("Authorization", "Bearer " + token);
        String out = mvc.perform(req).andExpect(status().is(expectStatus)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    private JsonNode login(String email, String password) throws Exception {
        return call(post("/api/auth/login"), Map.of("email", email, "password", password), null, 200);
    }

    private JsonNode refresh(String refreshToken, int expect) throws Exception {
        return call(post("/api/auth/refresh"), Map.of("refreshToken", refreshToken), null, expect);
    }

    private static String access(JsonNode t) { return t.get("accessToken").asText(); }

    private static String rt(JsonNode t) { return t.get("refreshToken").asText(); }

    @Test
    void fullFlow() throws Exception {
        // ---- public / signed out ----
        mvc.perform(get("/api/health")).andExpect(status().isOk());
        mvc.perform(get("/.well-known/jwks.json")).andExpect(jsonPath("$.keys[0].kty").value("RSA"))
                .andExpect(jsonPath("$.keys[0].d").doesNotExist());
        call(get("/api/me"), null, null, 401);
        call(get("/api/me"), null, "khong-phai-jwt", 401);

        // ---- first ADMIN from configuration; no sign-up API any more ----
        JsonNode adminLogin = login("admin@test.vn", "admin-pass-123");
        String admin = access(adminLogin);
        assertThat(adminLogin.get("expiresIn").asLong()).isEqualTo(900);
        assertThat(adminLogin.get("refreshToken").asText()).contains(".");
        assertThat(call(get("/api/me"), null, admin, 200).get("role").asText()).isEqualTo("ADMIN");
        // No sign-up API: every user is created by ADMIN. /api/auth/** ignores tokens, so even with an ADMIN token it is 401.
        Map<String, String> selfSignup = Map.of("email", "x@x.vn", "password", "12345678", "displayName", "X");
        call(post("/api/auth/register"), selfSignup, null, 401);
        call(post("/api/auth/register"), selfSignup, admin, 401);
        call(post("/api/auth/login"), Map.of("email", "x@x.vn", "password", "12345678"), null, 401);

        // ---- ADMIN creates users ----
        JsonNode an = call(post("/api/admin/users"),
                Map.of("email", " An@Example.com ", "password", "mat-khau-1", "displayName", "Nguyễn Văn An"), admin, 201);
        String anId = an.get("id").asText();
        assertThat(an.get("email").asText()).isEqualTo("an@example.com");
        assertThat(an.get("role").asText()).isEqualTo("USER");
        assertThat(anId.charAt(14)).isEqualTo('8');
        // No MAIL_API_KEY in tests: the account is created, the welcome e-mail is just not sent
        assertThat(an.get("welcomeEmail").asText()).isEqualTo("DISABLED");
        call(post("/api/admin/users"), Map.of("email", "an@example.com", "password", "mat-khau-1", "displayName", "Trùng"), admin, 409);
        call(get("/api/admin/users"), null, null, 401);
        // Admin APIs all moved to /api/admin/**: the old paths are gone
        call(get("/api/users"), null, admin, 404);
        call(get("/api/sessions"), null, admin, 404);

        // ---- 2 devices signed in ----
        JsonNode laptop = call(post("/api/auth/login"),
                Map.of("email", "an@example.com", "password", "mat-khau-1", "deviceName", "Laptop văn phòng"), null, 200);
        String phoneBody = json.writeValueAsString(Map.of("email", "an@example.com", "password", "mat-khau-1"));
        JsonNode phone = json.readTree(mvc.perform(post("/api/auth/login").header("User-Agent", IPHONE)
                .contentType(MediaType.APPLICATION_JSON).content(phoneBody))
                .andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        call(get("/api/admin/users"), null, access(laptop), 403);
        // Lookup used by other services before sharing: yes / no only, signed-in users only
        call(get("/api/users/exists").param("email", " Admin@Test.vn "), null, access(laptop), 204);
        call(get("/api/users/exists").param("email", "ghost@example.com"), null, access(laptop), 404);
        call(get("/api/users/exists"), null, access(laptop), 404);
        call(get("/api/users/exists").param("email", "an@example.com"), null, null, 401);
        JsonNode mine = call(get("/api/me/sessions"), null, access(laptop), 200);
        assertThat(mine.size()).isEqualTo(2);
        assertThat(mine.get(0).get("deviceName").asText()).isEqualTo("iPhone · Safari");
        assertThat(mine.get(1).get("deviceName").asText()).isEqualTo("Laptop văn phòng");
        assertThat(mine.get(1).get("current").asBoolean()).isEqualTo(true);

        // ---- rotating refresh + detecting reuse of an old token ----
        String rt1 = rt(phone);
        JsonNode p2 = refresh(rt1, 200);
        assertThat(rt(p2)).isNotEqualTo(rt1);
        assertThat(p2.get("sessionId").asText()).isEqualTo(phone.get("sessionId").asText());
        call(get("/api/me"), null, access(p2), 200);
        // Client attaches a broken / expired access token to the refresh request: refreshing must still work
        JsonNode viaBadHeader = call(post("/api/auth/refresh"), Map.of("refreshToken", rt(p2)), "khong-phai-jwt", 200);
        p2 = viaBadHeader;
        JsonNode p3 = refresh(rt(p2), 200);
        refresh(rt(p2), 409);                 // just replaced (2 tabs refreshing at once): error, not revoked
        refresh(rt(p3), 200);
        refresh(rt1, 401);                    // old token from 2 rotations ago: leaked -> revoke the whole session
        refresh(rt(p3), 401);
        call(get("/api/me"), null, access(p2), 401);
        assertThat(call(get("/api/me/sessions"), null, access(laptop), 200).size()).isEqualTo(1);
        refresh("rac", 401);
        refresh("01a1b6a2-fe5f-8622-8157-3dda8e824257.aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", 401);

        // ---- sign out ----
        JsonNode tmp = login("an@example.com", "mat-khau-1");
        call(post("/api/auth/logout"), Map.of("refreshToken", rt(tmp)), null, 204);
        call(get("/api/me"), null, access(tmp), 401);
        refresh(rt(tmp), 401);
        call(post("/api/auth/logout"), Map.of("refreshToken", rt(tmp)), null, 204);

        // ---- ADMIN changes the role: old access tokens are rejected, a refresh gets the new role ----
        call(patch("/api/admin/users/" + anId), Map.of("role", "VERIFIED_USER"), admin, 200);
        call(patch("/api/admin/users/" + anId), Map.of("role", "SUPERMAN"), admin, 400);
        call(get("/api/me"), null, access(laptop), 401);
        laptop = refresh(rt(laptop), 200);
        assertThat(call(get("/api/me"), null, access(laptop), 200).get("role").asText()).isEqualTo("VERIFIED_USER");

        // ---- ADMIN views / revokes sessions ----
        JsonNode all = call(get("/api/admin/sessions"), null, admin, 200);
        assertThat(all.get("total").asLong()).isEqualTo(2);  // admin + An's laptop
        assertThat(call(get("/api/admin/users/" + anId + "/sessions"), null, admin, 200).size()).isEqualTo(1);
        call(get("/api/admin/sessions"), null, access(laptop), 403);
        call(delete("/api/admin/users/" + anId + "/sessions"), null, admin, 204);
        refresh(rt(laptop), 401);
        call(get("/api/me"), null, access(laptop), 401);

        // ---- change password: keep the current session, sign out other devices ----
        JsonNode a = login("an@example.com", "mat-khau-1");
        JsonNode b = login("an@example.com", "mat-khau-1");
        call(post("/api/me/password"), Map.of("currentPassword", "sai-roi-123", "newPassword", "mat-khau-2"), access(a), 400);
        call(post("/api/me/password"), Map.of("currentPassword", "mat-khau-1", "newPassword", "mat-khau-2"), access(a), 204);
        call(get("/api/me"), null, access(a), 401);
        a = refresh(rt(a), 200);
        call(get("/api/me"), null, access(a), 200);
        refresh(rt(b), 401);
        call(post("/api/auth/login"), Map.of("email", "an@example.com", "password", "mat-khau-1"), null, 401);

        // ---- at most 3 sessions per user: close the least recently used one ----
        login("an@example.com", "mat-khau-2");
        login("an@example.com", "mat-khau-2");
        login("an@example.com", "mat-khau-2");
        assertThat(call(get("/api/admin/users/" + anId + "/sessions"), null, admin, 200).size()).isEqualTo(3);
        refresh(rt(a), 401);

        // ---- lock the account: everything signed out, cannot sign in ----
        JsonNode c = login("an@example.com", "mat-khau-2");
        call(patch("/api/admin/users/" + anId), Map.of("enabled", false), admin, 200);
        call(get("/api/me"), null, access(c), 401);
        refresh(rt(c), 401);
        call(post("/api/auth/login"), Map.of("email", "an@example.com", "password", "mat-khau-2"), null, 403);
        call(patch("/api/admin/users/" + anId), Map.of("enabled", true), admin, 200);

        // ---- there is always at least one ADMIN; cannot delete yourself ----
        String adminId = call(get("/api/me"), null, admin, 200).get("id").asText();
        call(patch("/api/admin/users/" + adminId), Map.of("role", "USER"), admin, 409);
        call(delete("/api/admin/users/" + adminId), null, admin, 409);

        // ---- delete a user: their sessions go too ----
        JsonNode d = login("an@example.com", "mat-khau-2");
        call(delete("/api/admin/users/" + anId), null, admin, 204);
        call(get("/api/admin/users/" + anId), null, admin, 404);
        refresh(rt(d), 401);
        call(get("/api/me"), null, access(d), 401);

        // ---- too many wrong passwords -> 429 ----
        call(post("/api/admin/users"), Map.of("email", "e@example.com", "password", "mat-khau-9", "displayName", "E"), admin, 201);
        for (int i = 0; i < 3; i++) {
            call(post("/api/auth/login"), Map.of("email", "e@example.com", "password", "sai-sai-sai"), null, 401);
        }
        call(post("/api/auth/login"), Map.of("email", "e@example.com", "password", "mat-khau-9"), null, 429);
    }
}
