package com.kai.japanese;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** Script line times fixed by admins: anyone signed in reads, only ADMIN saves. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:jptiming;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "spring.jpa.hibernate.ddl-auto=create-drop",
        "spring.sql.init.mode=never",
})
@AutoConfigureMockMvc
@DirtiesContext
class TimingApiTest {

    private static final String ADMIN = UUID.randomUUID().toString();
    private static final String USER = UUID.randomUUID().toString();

    @Autowired
    MockMvc mvc;

    @Autowired
    ObjectMapper json;

    private JsonNode call(MockHttpServletRequestBuilder req, String user, String role, Object body, int expect) throws Exception {
        if (user != null) req.with(jwt().jwt(j -> j.subject(user).claim("role", role))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role)));
        if (body != null) req.contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(body));
        String out = mvc.perform(req).andExpect(status().is(expect)).andReturn().getResponse().getContentAsString();
        return out.isEmpty() ? null : json.readTree(out);
    }

    @Test
    void adminSavesEveryoneReads() throws Exception {
        String url = "/api/timing/choukai/50";
        call(get(url), null, null, null, 401);
        assertThat(call(get(url), USER, "USER", null, 200)).isEmpty();

        Map<String, Object> body = Map.of("lines", Map.of("3", List.of(12.3456, 15.8), "0", List.of(0, 2.5)));
        call(put(url + "/2"), null, null, body, 401);
        call(put(url + "/2"), USER, "USER", body, 403);
        call(put(url + "/2"), USER, "VERIFIED_USER", body, 403);
        JsonNode saved = call(put(url + "/2"), ADMIN, "ADMIN", body, 200);
        assertThat(saved.get("lines").get("3").get(0).asDouble()).isEqualTo(12.346);

        JsonNode list = call(get(url), USER, "USER", null, 200);
        assertThat(list).hasSize(1);
        assertThat(list.get(0).get("section").asInt()).isEqualTo(2);
        assertThat(list.get(0).get("lines").get("0").get(1).asDouble()).isEqualTo(2.5);

        // replaced as a whole; an empty object is refused (it would leave the script untimed)
        call(put(url + "/2"), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(3, 4))), 200);
        assertThat(call(get(url), USER, "USER", null, 200).get(0).get("lines").has("3")).isFalse();
        call(put(url + "/2"), ADMIN, "ADMIN", Map.of("lines", Map.of()), 400);
        assertThat(call(get(url), USER, "USER", null, 200)).hasSize(1);
    }

    @Test
    void rejectsBadTimes() throws Exception {
        String url = "/api/timing/choukai/49/1";
        call(put(url), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(5, 4))), 400);
        call(put(url), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(-1, 4))), 400);
        call(put(url), ADMIN, "ADMIN", Map.of("lines", Map.of("x", List.of(1, 4))), 400);
        call(put(url), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(1))), 400);
        call(put("/api/timing/choukai/49/0"), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(1, 4))), 400);
        call(put("/api/timing/cho..kai/49/1"), ADMIN, "ADMIN", Map.of("lines", Map.of("1", List.of(1, 4))), 400);
    }
}
