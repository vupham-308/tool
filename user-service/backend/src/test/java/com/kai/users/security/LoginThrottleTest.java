package com.kai.users.security;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;

import org.junit.jupiter.api.Test;

class LoginThrottleTest {

    static final class FakeClock extends Clock {
        Instant now = Instant.parse("2026-01-01T00:00:00Z");
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
    }

    @Test
    void blocksAfterLimitAndUnblocksAfterWindow() {
        FakeClock clock = new FakeClock();
        LoginThrottle t = new LoginThrottle(3, Duration.ofMinutes(15), clock);
        for (int i = 0; i < 3; i++) {
            assertFalse(t.blocked("email:a", 1));
            t.fail("email:a", "ip:1");
        }
        assertTrue(t.blocked("email:a", 1));
        assertFalse(t.blocked("ip:1", 5), "IP duoc sai nhieu hon");
        assertFalse(t.blocked("email:b", 1));
        clock.now = clock.now.plus(Duration.ofMinutes(16));
        assertFalse(t.blocked("email:a", 1));
    }

    @Test
    void successClearsOnlyThatKey() {
        LoginThrottle t = new LoginThrottle(2, Duration.ofMinutes(15), new FakeClock());
        t.fail("email:a", "ip:1");
        t.fail("email:a", "ip:1");
        assertTrue(t.blocked("email:a", 1));
        t.success("email:a");
        assertFalse(t.blocked("email:a", 1));
        assertTrue(t.blocked("ip:1", 1));
    }
}
