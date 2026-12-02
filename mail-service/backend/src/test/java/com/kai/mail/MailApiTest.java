package com.kai.mail;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.Base64;
import java.util.List;
import java.util.Map;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.kai.mail.service.BrevoClient;

/** The internal API: client keys, the three kinds of content, sender rules, limits, idempotency. Brevo is mocked. */
@SpringBootTest(properties = {
        "app.brevo.api-key=test-key",
        "app.clients=user-service=uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu,study-quiz=qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq,limit-test=llllllllllllllllllllllllllllllll",
        "app.sender.email=no-reply@kaidz.xyz",
        "app.sender.allowed=@mail.kaidz.xyz,support@kaidz.xyz",
        "app.limits.per-client-per-hour=20",
})
@AutoConfigureMockMvc
@DirtiesContext
class MailApiTest {

    private static final String USERS = "uuuuuuuuuuuuuuuuuuuuuuuuuuuuuuuu";
    private static final String QUIZ = "qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq";
    /** Used only by the hourly-limit test, so other tests do not eat its quota. */
    private static final String LIMITED = "llllllllllllllllllllllllllllllll";

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    @MockitoBean
    BrevoClient brevo;

    @BeforeEach
    void brevoAccepts() {
        reset(brevo);
        when(brevo.send(any())).thenReturn("<msg@brevo>");
    }

    private JsonNode call(MockHttpServletRequestBuilder req, String key, Object body, int expect) throws Exception {
        if (key != null) req.header("X-Api-Key", key);
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> lastPayload() {
        ArgumentCaptor<Map<String, Object>> c = ArgumentCaptor.forClass(Map.class);
        verify(brevo, org.mockito.Mockito.atLeastOnce()).send(c.capture());
        return c.getValue();
    }

    private static Map<String, Object> to(String email) {
        return Map.of("email", email);
    }

    @Test
    void keysAndHealth() throws Exception {
        assertThat(call(get("/api/health"), null, null, 200).get("mode").asText()).isEqualTo("live");
        call(get("/api/mail/templates"), null, null, 401);
        call(get("/api/mail/templates"), "wrong-key-wrong-key-wrong-key-xx", null, 401);
        JsonNode t = call(get("/api/mail/templates"), USERS, null, 200);
        assertThat(t.findValuesAsText("name")).contains("generic", "welcome", "password-reset", "verification-code", "share-invite");
    }

    @Test
    void builtInTemplateIsFilledEscapedAndTagged() throws Exception {
        JsonNode r = call(post("/api/mail/send"), USERS, Map.of(
                "to", List.of(Map.of("email", "an@example.com", "name", "An")),
                "template", "welcome",
                "params", Map.of("name", "An <script>", "loginUrl", "https://kaidz.xyz/")), 200);
        assertThat(r.get("status").asText()).isEqualTo("SENT");
        assertThat(r.get("messageId").asText()).isEqualTo("<msg@brevo>");
        Map<String, Object> p = lastPayload();
        assertThat(p.get("subject")).isEqualTo("Chào mừng An <script> đến với Hộp đồ nghề");
        assertThat((String) p.get("htmlContent")).contains("An &lt;script&gt;").doesNotContain("<script>").contains("https://kaidz.xyz/");
        assertThat((String) p.get("textContent")).contains("Đăng nhập (https://kaidz.xyz/)");
        assertThat((List<String>) p.get("tags")).containsExactly("user-service");
        assertThat(((Map<String, Object>) p.get("sender")).get("email")).isEqualTo("no-reply@kaidz.xyz");

        // Missing required param / unknown template / non-http link
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("an@example.com")), "template", "password-reset"), 400);
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("an@example.com")), "template", "nope"), 400);
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("an@example.com")), "template", "generic",
                "params", Map.of("title", "t", "message", "m", "actionUrl", "javascript:alert(1)")), 400);
    }

    @Test
    void passwordResetShowsTheNewPassword() throws Exception {
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("an@example.com")), "template", "password-reset",
                "params", Map.of("name", "An", "newPassword", "Xy7&k<2q", "loginUrl", "https://kaidz.xyz/")), 200);
        Map<String, Object> p = lastPayload();
        assertThat(p.get("subject")).isEqualTo("Mật khẩu mới cho tài khoản Hộp đồ nghề");
        assertThat((String) p.get("htmlContent")).contains("Xy7&amp;k&lt;2q");
        assertThat((String) p.get("textContent")).contains("Xy7&k<2q").contains("đổi mật khẩu");
    }

    @Test
    void ownHtmlAndBrevoTemplate() throws Exception {
        call(post("/api/mail/send"), QUIZ, Map.of("to", List.of(to("an@example.com")), "subject", "Xin chào",
                "html", "<p>Một <b>đoạn</b> HTML</p>", "tags", List.of("share")), 200);
        Map<String, Object> p = lastPayload();
        assertThat(p.get("textContent")).isEqualTo("Một đoạn HTML");
        assertThat((List<String>) p.get("tags")).containsExactly("study-quiz", "share");

        call(post("/api/mail/send"), QUIZ, Map.of("to", List.of(to("an@example.com")), "brevoTemplateId", 12,
                "params", Map.of("code", "123456")), 200);
        p = lastPayload();
        assertThat(p.get("templateId")).isEqualTo(12L);
        assertThat(p).doesNotContainKey("htmlContent");

        // Exactly one kind of content; html needs a subject
        call(post("/api/mail/send"), QUIZ, Map.of("to", List.of(to("an@example.com")), "subject", "x"), 400);
        call(post("/api/mail/send"), QUIZ, Map.of("to", List.of(to("an@example.com")), "html", "<p>x</p>"), 400);
        call(post("/api/mail/send"), QUIZ, Map.of("to", List.of(to("an@example.com")), "template", "generic",
                "brevoTemplateId", 3, "params", Map.of("title", "t", "message", "m")), 400);
    }

    @Test
    void senderRulesAndValidation() throws Exception {
        Map<String, Object> base = Map.of("to", List.of(to("an@example.com")), "subject", "s", "text", "t");
        call(post("/api/mail/send"), USERS, with(base, "fromEmail", "evil@gmail.com"), 403);
        call(post("/api/mail/send"), USERS, with(base, "fromEmail", "news@mail.kaidz.xyz"), 200);
        call(post("/api/mail/send"), USERS, with(base, "fromEmail", "support@kaidz.xyz"), 200);
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("not-an-email")), "subject", "s", "text", "t"), 400);
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(), "subject", "s", "text", "t"), 400);
        call(post("/api/mail/send"), USERS, with(base, "attachments", List.of(Map.of("name", "a.txt", "content", "%%%"))), 400);
        call(post("/api/mail/send"), USERS, with(base, "attachments",
                List.of(Map.of("name", "a.txt", "content", Base64.getEncoder().encodeToString("xin chào".getBytes())))), 200);
    }

    @Test
    void idempotencyAndHourlyLimit() throws Exception {
        Map<String, Object> m = Map.of("to", List.of(to("an@example.com")), "subject", "s", "text", "t", "idempotencyKey", "reset-42");
        JsonNode a = call(post("/api/mail/send"), LIMITED, m, 200);
        JsonNode b = call(post("/api/mail/send"), LIMITED, m, 200);
        assertThat(b.get("id").asText()).isEqualTo(a.get("id").asText());
        verify(brevo, times(1)).send(any());

        // Limit 20 recipients per hour per client (1 used just above + 19 = full)
        List<Map<String, Object>> many = new java.util.ArrayList<>();
        for (int i = 0; i < 19; i++) many.add(to("p" + i + "@example.com"));
        call(post("/api/mail/send"), LIMITED, Map.of("to", many, "subject", "s", "text", "t"), 200);
        call(post("/api/mail/send"), LIMITED, Map.of("to", List.of(to("e@example.com")), "subject", "s", "text", "t"), 429);
        // Another client has its own count
        reset(brevo);
        call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("e@example.com")), "subject", "s", "text", "t"), 200);
    }

    @Test
    void brevoErrorsAreReported() throws Exception {
        when(brevo.send(any())).thenThrow(new com.kai.mail.exception.ApiException(org.springframework.http.HttpStatus.BAD_GATEWAY, "down"));
        JsonNode r = call(post("/api/mail/send"), USERS, Map.of("to", List.of(to("x@example.com")), "subject", "s", "text", "t"), 502);
        assertThat(r.get("message").asText()).isEqualTo("down");
        verify(brevo, never()).send(Map.of());
    }

    private static Map<String, Object> with(Map<String, Object> base, String k, Object v) {
        Map<String, Object> m = new java.util.HashMap<>(base);
        m.put(k, v);
        return m;
    }
}
