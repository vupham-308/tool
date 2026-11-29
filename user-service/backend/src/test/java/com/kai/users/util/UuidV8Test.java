package com.kai.users.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;

import org.junit.jupiter.api.Test;

class UuidV8Test {

    static final class FakeClock extends Clock {
        long ms = Instant.parse("2026-11-07T15:30:00Z").toEpochMilli();
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return this; }
        @Override public Instant instant() { return Instant.ofEpochMilli(ms); }
        @Override public long millis() { return ms; }
    }

    /** PostgreSQL compares uuid by bytes = comparing lowercase hex strings. */
    private static boolean after(UUID a, UUID b) {
        return a.toString().compareTo(b.toString()) > 0;
    }

    @Test
    void versionVariantAndTimestamp() {
        FakeClock clock = new FakeClock();
        UUID id = new UuidV8(clock, new SecureRandom()).generate();
        assertEquals(8, id.version());
        assertEquals(2, id.variant(), "variant RFC 9562 (bit 10)");
        assertEquals(Instant.ofEpochMilli(clock.ms), UuidV8.timestamp(id));
        assertEquals('8', id.toString().charAt(14));
        assertEquals(8, UuidV8.next().version());
    }

    @Test
    void strictlyIncreasingEvenWithinOneMillisecondAndCounterOverflow() {
        FakeClock clock = new FakeClock();
        UuidV8 gen = new UuidV8(clock, new SecureRandom());
        Set<UUID> seen = new HashSet<>();
        UUID prev = gen.generate();
        seen.add(prev);
        // 10,000 ids in the same millisecond: the 12-bit counter overflows -> borrow the next millisecond
        for (int i = 0; i < 10_000; i++) {
            UUID id = gen.generate();
            assertTrue(after(id, prev), "phai tang dan: " + prev + " -> " + id);
            assertTrue(seen.add(id));
            prev = id;
        }
        assertTrue(UuidV8.timestamp(prev).toEpochMilli() > clock.ms, "da muon sang mili giay sau");
    }

    @Test
    void clockGoingBackwardsKeepsOrder() {
        FakeClock clock = new FakeClock();
        UuidV8 gen = new UuidV8(clock, new SecureRandom());
        UUID a = gen.generate();
        clock.ms -= 5_000;
        UUID b = gen.generate();
        assertTrue(after(b, a));
        clock.ms += 10_000;
        UUID c = gen.generate();
        assertTrue(after(c, b));
        assertEquals(Instant.ofEpochMilli(clock.ms), UuidV8.timestamp(c));
    }
}
