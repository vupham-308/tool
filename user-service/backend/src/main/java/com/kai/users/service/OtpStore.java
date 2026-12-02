package com.kai.users.service;

import java.time.Duration;
import java.util.UUID;

/**
 * Storage of pending password changes (Redis in production): one per user, each key with its own expiry.
 * All operations are atomic so two tabs cannot use one code twice or guess more than allowed.
 */
public interface OtpStore {

    /** A pending change: requestId (returned to the browser), code hash, BCrypt hash of the new password. */
    record Pending(String requestId, String codeHash, String newPasswordHash) {
    }

    /** Result of a confirmation: OK (with the new password hash), WRONG (attemptsLeft), LOCKED (too many wrong), NOT_FOUND. */
    record Confirm(Status status, String newPasswordHash, int attemptsLeft) {
        public enum Status { OK, WRONG, LOCKED, NOT_FOUND }
    }

    /** Replaces any earlier pending change of the user (the old code stops working). */
    void save(UUID user, Pending p, Duration ttl);

    /** Checks the code; deletes the pending change when right or after maxAttempts wrong codes. */
    Confirm confirm(UUID user, String requestId, String codeHash, int maxAttempts);

    void clear(UUID user);

    /** Starts a cooldown; false when one is still running (then {@link #cooldownLeft} tells how long). */
    boolean startCooldown(UUID user, Duration d);

    long cooldownLeftSeconds(UUID user);

    void endCooldown(UUID user);

    /** Counts one more code request in the current window; returns the count so far. */
    long countRequest(UUID user, Duration window);
}
