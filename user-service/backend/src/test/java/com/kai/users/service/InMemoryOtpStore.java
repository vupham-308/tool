package com.kai.users.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;

/** OtpStore for tests: same rules as the Redis one (expiry, attempts, cooldown, hourly count) on a test clock. */
class InMemoryOtpStore implements OtpStore {

    private record Entry(Pending p, Instant until, int attempts) {
    }

    private final Supplier<Instant> now;
    private final Map<UUID, Entry> pending = new HashMap<>();
    private final Map<UUID, Instant> cooldown = new HashMap<>();
    private final Map<UUID, long[]> hourly = new HashMap<>();
    private final Map<UUID, Instant> hourlyUntil = new HashMap<>();

    InMemoryOtpStore(Supplier<Instant> now) {
        this.now = now;
    }

    InMemoryOtpStore(Clock clock) {
        this(clock::instant);
    }

    @Override
    public synchronized void save(UUID user, Pending p, Duration ttl) {
        pending.put(user, new Entry(p, now.get().plus(ttl), 0));
    }

    @Override
    public synchronized Confirm confirm(UUID user, String requestId, String codeHash, int maxAttempts) {
        Entry e = pending.get(user);
        if (e == null || !e.until().isAfter(now.get()) || !e.p().requestId().equals(requestId)) {
            return new Confirm(Confirm.Status.NOT_FOUND, null, 0);
        }
        if (e.p().codeHash().equals(codeHash)) {
            pending.remove(user);
            return new Confirm(Confirm.Status.OK, e.p().newPasswordHash(), 0);
        }
        int a = e.attempts() + 1;
        if (a >= maxAttempts) {
            pending.remove(user);
            return new Confirm(Confirm.Status.LOCKED, null, 0);
        }
        pending.put(user, new Entry(e.p(), e.until(), a));
        return new Confirm(Confirm.Status.WRONG, null, maxAttempts - a);
    }

    @Override
    public synchronized void clear(UUID user) {
        pending.remove(user);
    }

    @Override
    public synchronized boolean startCooldown(UUID user, Duration d) {
        Instant until = cooldown.get(user);
        if (until != null && until.isAfter(now.get())) return false;
        cooldown.put(user, now.get().plus(d));
        return true;
    }

    @Override
    public synchronized long cooldownLeftSeconds(UUID user) {
        Instant until = cooldown.get(user);
        return until == null ? 0 : Math.max(0, Duration.between(now.get(), until).toSeconds());
    }

    @Override
    public synchronized void endCooldown(UUID user) {
        cooldown.remove(user);
    }

    @Override
    public synchronized long countRequest(UUID user, Duration window) {
        Instant until = hourlyUntil.get(user);
        if (until == null || !until.isAfter(now.get())) {
            hourly.put(user, new long[] {0});
            hourlyUntil.put(user, now.get().plus(window));
        }
        return ++hourly.get(user)[0];
    }
}
