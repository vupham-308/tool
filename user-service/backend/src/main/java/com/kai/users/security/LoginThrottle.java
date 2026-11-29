package com.kai.users.security;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.Map;

/**
 * In-memory password-guessing protection: counts failed sign-ins per key (e.g. "ip:1.2.3.4", "email:a@b.c").
 * Over the threshold within the time window it blocks; it unblocks when the window passes.
 */
public final class LoginThrottle {

    private final int maxFails;
    private final Duration window;
    private final Clock clock;
    private final Map<String, Deque<Instant>> fails = new HashMap<>();

    public LoginThrottle(int maxFails, Duration window, Clock clock) {
        this.maxFails = maxFails;
        this.window = window;
        this.clock = clock;
    }

    /** Whether this key failed more than maxFails * multiplier times within the time window. */
    public synchronized boolean blocked(String key, int multiplier) {
        Deque<Instant> d = fails.get(key);
        if (d == null) return false;
        prune(d, clock.instant());
        if (d.isEmpty()) {
            fails.remove(key);
            return false;
        }
        return d.size() >= (long) maxFails * multiplier;
    }

    public synchronized void fail(String... keys) {
        Instant now = clock.instant();
        for (String k : keys) {
            // Memory cap: if there are too many keys (scattered attack), clean up first
            if (fails.size() > 50_000) fails.values().removeIf(d -> { prune(d, now); return d.isEmpty(); });
            fails.computeIfAbsent(k, x -> new ArrayDeque<>()).addLast(now);
        }
    }

    /** Successful sign-in: clear the email's counter (keep the IP's). */
    public synchronized void success(String key) {
        fails.remove(key);
    }

    private void prune(Deque<Instant> d, Instant now) {
        Instant cutoff = now.minus(window);
        while (!d.isEmpty() && d.peekFirst().isBefore(cutoff)) d.removeFirst();
    }
}
