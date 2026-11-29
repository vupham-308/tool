package com.kai.flashcard.util;

import java.security.SecureRandom;
import java.time.Clock;
import java.util.UUID;

/**
 * Generates version 8 UUIDs (RFC 9562, section 5.8), same as file-transfer / user-service:
 * 48-bit time (ms) + version + 12-bit counter + variant + 62 random bits.
 * A later id is always greater than an earlier one, so the primary-key index is written sequentially.
 */
public final class UuidV8 {

    private static final UuidV8 DEFAULT = new UuidV8(Clock.systemUTC(), new SecureRandom());

    private static final int COUNTER_MAX = (1 << 12) - 1;
    private static final long TIMESTAMP_MAX = (1L << 48) - 1;

    private final Clock clock;
    private final SecureRandom random;
    private long lastMillis = -1;
    private int counter;

    UuidV8(Clock clock, SecureRandom random) {
        this.clock = clock;
        this.random = random;
    }

    public static UUID next() {
        return DEFAULT.generate();
    }

    synchronized UUID generate() {
        long now = clock.millis();
        if (now > lastMillis) {
            lastMillis = now;
            counter = random.nextInt(COUNTER_MAX / 2 + 1);
        } else if (counter < COUNTER_MAX) {
            counter++;
        } else {
            lastMillis++;
            counter = 0;
        }
        if (lastMillis > TIMESTAMP_MAX) throw new IllegalStateException("Timestamp exceeds 48 bits");
        long msb = (lastMillis << 16) | (0x8L << 12) | counter;
        long lsb = (random.nextLong() & 0x3FFF_FFFF_FFFF_FFFFL) | 0x8000_0000_0000_0000L;
        return new UUID(msb, lsb);
    }
}
