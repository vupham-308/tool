package com.kai.filetransfer.util;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;

/**
 * Generates version 8 UUIDs (RFC 9562, section 5.8: custom, implementation-defined bit layout).
 *
 * <pre>
 *  bits 0..47    (48) Unix time, milliseconds          -> ids sort by creation time
 *  bits 48..51   (4)  version = 1000 (8)
 *  bits 52..63   (12) counter within the same millisecond -> increasing, order never repeats
 *  bits 64..65   (2)  variant = 10 (RFC 9562)
 *  bits 66..127  (62) random (SecureRandom)            -> other people's ids cannot be guessed
 * </pre>
 *
 * Within one process a later id is always greater than an earlier one (byte order, like PostgreSQL compares
 * the uuid type), even when more than 4096 ids are created in 1 millisecond or the clock goes backwards.
 * That way the primary-key index is written sequentially and does not fragment like random UUID v4.
 */
public final class UuidV8 {

    private static final UuidV8 DEFAULT = new UuidV8(Clock.systemUTC(), new SecureRandom());

    private static final int COUNTER_BITS = 12;
    private static final int COUNTER_MAX = (1 << COUNTER_BITS) - 1;
    private static final long TIMESTAMP_MAX = (1L << 48) - 1;

    private final Clock clock;
    private final SecureRandom random;
    private long lastMillis = -1;
    private int counter;

    UuidV8(Clock clock, SecureRandom random) {
        this.clock = clock;
        this.random = random;
    }

    /** New id for a record. */
    public static UUID next() {
        return DEFAULT.generate();
    }

    /** Creation time stored in the id (millisecond precision). */
    public static Instant timestamp(UUID id) {
        if (id.version() != 8) throw new IllegalArgumentException("Not a UUIDv8: " + id);
        return Instant.ofEpochMilli(id.getMostSignificantBits() >>> 16);
    }

    synchronized UUID generate() {
        long now = clock.millis();
        if (now > lastMillis) {
            lastMillis = now;
            // Start in the lower half to leave room to increase within the same millisecond; random so the id count is hard to guess
            counter = random.nextInt(COUNTER_MAX / 2 + 1);
        } else if (counter < COUNTER_MAX) {
            // Same millisecond (or the clock went backwards): bump the counter, keep the timestamp
            counter++;
        } else {
            // Counter exhausted: borrow the next millisecond to keep the order increasing
            lastMillis++;
            counter = 0;
        }
        if (lastMillis > TIMESTAMP_MAX) throw new IllegalStateException("Timestamp exceeds 48 bits");

        long msb = (lastMillis << 16) | (0x8L << 12) | counter;
        long lsb = (random.nextLong() & 0x3FFF_FFFF_FFFF_FFFFL) | 0x8000_0000_0000_0000L;
        return new UUID(msb, lsb);
    }
}
