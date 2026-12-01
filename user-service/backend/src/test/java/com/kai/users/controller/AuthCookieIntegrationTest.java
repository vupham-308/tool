package com.kai.users.controller;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.servlet.http.Cookie;

/** Refresh token cookie for the web UI, on its own in-memory H2 database:  mvn test */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:users-cookie-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DB_CLOSE_DELAY=-1",
        "app.jwt.key-file=target/test-jwt-private.pem",
        "app.admin.email=Admin@Test.vn",
        "app.admin.password=admin-pass-123",
})
@AutoConfigureMockMvc
@DirtiesContext
class AuthCookieIntegrationTest {

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private JsonNode postJson(String path, String body, String bearer, int expect) throws Exception {
        var req = post(path)
                .contentType(MediaType.APPLICATION_JSON).content(body);
        if (bearer != null) req.header("Authorization", "Bearer " + bearer);
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    private JsonNode login(String email, String password) throws Exception {
        return postJson("/api/auth/login", "{\"email\":\"" + email + "\",\"password\":\"" + password + "\"}", null, 200);
    }

    private static String access(JsonNode t) { return t.get("accessToken").asText(); }

    private static String rt(JsonNode t) { return t.get("refreshToken").asText(); }

    /** Web UI: refresh token only in an HttpOnly cookie (header X-Auth-Mode: cookie), never in the JSON. */
    @Test
    void cookieMode() throws Exception {
        String admin = access(login("admin@test.vn", "admin-pass-123"));
        postJson("/api/admin/users", "{\"email\":\"web@example.com\",\"password\":\"mat-khau-web\",\"displayName\":\"Web\"}", admin, 201);

        // ---- sign in: token in an HttpOnly / Secure / SameSite=Strict cookie limited to the auth path ----
        MockHttpServletResponse in = mvc.perform(post("/api/auth/login").header(MODE, "cookie")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"email\":\"web@example.com\",\"password\":\"mat-khau-web\"}"))
                .andExpect(status().isOk()).andReturn().getResponse();
        JsonNode t = json.readTree(in.getContentAsString());
        assertThat(t.get("accessToken").asText()).isNotBlank();
        assertThat(t.get("refreshToken").isNull()).isTrue();
        String setCookie = in.getHeader("Set-Cookie");
        assertThat(setCookie).startsWith("tb_refresh=").contains("HttpOnly", "Secure", "SameSite=Strict",
                "Path=/user-service/api/auth", "Max-Age=");
        String c1 = cookieValue(setCookie);

        // ---- refresh from the cookie (no body): a new cookie, old one stops working ----
        MockHttpServletResponse r = mvc.perform(post("/api/auth/refresh").header(MODE, "cookie").cookie(new Cookie("tb_refresh", c1)))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(json.readTree(r.getContentAsString()).get("refreshToken").isNull()).isTrue();
        String c2 = cookieValue(r.getHeader("Set-Cookie"));
        assertThat(c2).isNotEqualTo(c1);
        mvc.perform(post("/api/auth/refresh").header(MODE, "cookie").cookie(new Cookie("tb_refresh", c1)))
                .andExpect(status().isConflict());   // just replaced (another tab): 409, session kept

        // ---- CSRF guard: the cookie alone (no X-Auth-Mode header) is not accepted ----
        mvc.perform(post("/api/auth/refresh").cookie(new Cookie("tb_refresh", c2))).andExpect(status().isUnauthorized());

        // ---- moving an old (body) session to the cookie: body token + header -> cookie set ----
        JsonNode old = login("web@example.com", "mat-khau-web");
        MockHttpServletResponse moved = mvc.perform(post("/api/auth/refresh").header(MODE, "cookie")
                        .contentType(MediaType.APPLICATION_JSON).content("{\"refreshToken\":\"" + rt(old) + "\"}"))
                .andExpect(status().isOk()).andReturn().getResponse();
        assertThat(moved.getHeader("Set-Cookie")).startsWith("tb_refresh=").contains("HttpOnly");

        // ---- sign out: session ended, cookie cleared; the dead cookie then gets 401 and is cleared again ----
        MockHttpServletResponse out = mvc.perform(post("/api/auth/logout").header(MODE, "cookie").cookie(new Cookie("tb_refresh", c2)))
                .andExpect(status().isNoContent()).andReturn().getResponse();
        assertThat(out.getHeader("Set-Cookie")).startsWith("tb_refresh=;").contains("Max-Age=0");
        MockHttpServletResponse dead = mvc.perform(post("/api/auth/refresh").header(MODE, "cookie").cookie(new Cookie("tb_refresh", c2)))
                .andExpect(status().isUnauthorized()).andReturn().getResponse();
        assertThat(dead.getHeader("Set-Cookie")).contains("Max-Age=0");

        // ---- no cookie, no body -> 401; a form-encoded body -> 415 (not 500) ----
        mvc.perform(post("/api/auth/refresh").header(MODE, "cookie")).andExpect(status().isUnauthorized());
        mvc.perform(post("/api/auth/refresh").header(MODE, "cookie").contentType(MediaType.APPLICATION_FORM_URLENCODED).content("a=b"))
                .andExpect(status().isUnsupportedMediaType());
    }

    private static final String MODE = "X-Auth-Mode";

    private static String cookieValue(String setCookie) {
        return setCookie.substring(setCookie.indexOf('=') + 1, setCookie.indexOf(';'));
    }
}
