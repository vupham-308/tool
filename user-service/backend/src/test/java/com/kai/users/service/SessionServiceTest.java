package com.kai.users.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import com.kai.users.exception.ApiException;

class SessionServiceTest {

    @Test
    void refreshTokenFormat() {
        String secret = "a".repeat(43);
        String id = "01a1b6a2-fe5f-8622-8157-3dda8e824257";
        assertEquals(id, SessionService.idOf(id + "." + secret).toString());
        assertEquals(secret, SessionService.secretOf(id + "." + secret));
        assertEquals(64, SessionService.hash(secret).length());
        assertTrue(SessionService.same(SessionService.hash(secret), SessionService.hash(secret)));
        assertFalse(SessionService.same(SessionService.hash(secret), null));
        for (String bad : new String[] {"", "abc", "." + secret, "not-a-uuid." + secret, id + ".short", id}) {
            try {
                SessionService.secretOf(bad);
                throw new AssertionError("phai loi: " + bad);
            } catch (ApiException expected) {
                assertEquals(HttpStatus.UNAUTHORIZED, expected.getStatus());
            }
        }
    }
}
