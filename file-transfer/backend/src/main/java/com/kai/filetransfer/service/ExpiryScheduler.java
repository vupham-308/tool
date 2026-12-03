package com.kai.filetransfer.service;

import java.time.Instant;
import java.util.UUID;

/**
 * Tells the expiry mechanism when a stored file / note expires. With Redis on (app.expiry.redis=true) this sets a Redis
 * key that expires at that moment, and its "expired" event deletes the item at once ({@link ExpiryHandler}).
 * Without Redis it does nothing: the database sweep deletes expired items.
 */
public interface ExpiryScheduler {

    enum Kind { FILE, NOTE }

    void schedule(Kind kind, UUID id, Instant expiresAt);

    void cancel(Kind kind, UUID id);

    /** Does nothing (no Redis): the database sweep handles expiry. */
    ExpiryScheduler NONE = new ExpiryScheduler() {
        @Override public void schedule(Kind kind, UUID id, Instant expiresAt) { }
        @Override public void cancel(Kind kind, UUID id) { }
    };
}
