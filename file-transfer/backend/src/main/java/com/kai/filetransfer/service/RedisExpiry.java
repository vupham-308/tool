package com.kai.filetransfer.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.event.EventListener;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.redis.connection.Message;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.listener.PatternTopic;
import org.springframework.data.redis.listener.RedisMessageListenerContainer;

import com.kai.filetransfer.model.Note;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.NoteRepository;
import com.kai.filetransfer.repository.StoredFileRepository;

/**
 * Expiry through the shared Redis (app.expiry.redis=true). Keys (value empty, TTL = time left):
 * <pre>
 * ft:exp:file:{id}   a stored file (also an upload in progress: its upload window)
 * ft:exp:note:{id}   a "My file" note
 * </pre>
 * When a key expires Redis publishes "__keyevent@N__:expired"; {@link ExpiryHandler} then checks the database and
 * deletes the item. Redis keeps nothing on disk, so at start-up every live item gets its key again.
 */
@Configuration
@ConditionalOnProperty(name = "app.expiry.redis", havingValue = "true")
public class RedisExpiry implements ExpiryScheduler {

    private static final Logger log = LoggerFactory.getLogger(RedisExpiry.class);
    static final String PREFIX = "ft:exp:";
    private static final Duration MIN_TTL = Duration.ofMillis(10);

    private final StringRedisTemplate redis;
    private final StoredFileRepository files;
    private final NoteRepository notes;
    private final Clock clock = Clock.systemUTC();

    public RedisExpiry(StringRedisTemplate redis, StoredFileRepository files, NoteRepository notes) {
        this.redis = redis;
        this.files = files;
        this.notes = notes;
    }

    static String key(Kind kind, UUID id) {
        return PREFIX + kind.name().toLowerCase() + ":" + id;
    }

    @Override
    public void schedule(Kind kind, UUID id, Instant expiresAt) {
        if (expiresAt == null) return;
        Duration ttl = Duration.between(clock.instant(), expiresAt);
        if (ttl.compareTo(MIN_TTL) < 0) ttl = MIN_TTL;
        try {
            redis.opsForValue().set(key(kind, id), "", ttl);
        } catch (RuntimeException e) {
            log.warn("Could not set the Redis expiry of {} {} (the database sweep will delete it): {}", kind, id, e.getMessage());
        }
    }

    @Override
    public void cancel(Kind kind, UUID id) {
        try {
            redis.delete(key(kind, id));
        } catch (RuntimeException e) {
            log.debug("Could not remove the Redis expiry of {} {}: {}", kind, id, e.getMessage());
        }
    }

    private volatile RedisMessageListenerContainer container;

    /**
     * After start-up, in the background until it works (every 30 s): turn on expired events in Redis
     * (notify-keyspace-events Ex), subscribe to them, then give every live item its expiry key again.
     * The listener is not a Spring-managed bean on purpose: this service must start (and its database sweep work)
     * even while Redis is down.
     */
    @EventListener(ApplicationReadyEvent.class)
    public void connect(ApplicationReadyEvent event) {
        RedisConnectionFactory factory = event.getApplicationContext().getBean(RedisConnectionFactory.class);
        ExpiryHandler handler = event.getApplicationContext().getBean(ExpiryHandler.class);
        Thread.ofVirtual().name("redis-expiry").start(() -> {
            for (int attempt = 1; ; attempt++) {
                RedisMessageListenerContainer c = new RedisMessageListenerContainer();
                try {
                    try (var conn = factory.getConnection()) {
                        conn.serverCommands().setConfig("notify-keyspace-events", "Ex");
                    }
                    c.setConnectionFactory(factory);
                    c.addMessageListener((Message m, byte[] pattern) -> handler.expired(new String(m.getBody())),
                            new PatternTopic("__keyevent@*__:expired"));
                    c.afterPropertiesSet();
                    c.start();
                    container = c;
                    resync();
                    log.info("Redis expiry is on: listening for expired keys");
                    return;
                } catch (Exception e) {
                    if (attempt == 1 || attempt % 20 == 0) {
                        log.warn("Redis expiry not connected yet (the database sweep still deletes expired items): {}", e.getMessage());
                    }
                    try {
                        c.destroy();
                    } catch (Exception ignored) {
                        // never started
                    }
                    try {
                        Thread.sleep(30_000);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return;
                    }
                }
            }
        });
    }

    @jakarta.annotation.PreDestroy
    void stop() throws Exception {
        if (container != null) container.destroy();
    }

    /** Redis keeps nothing on disk: give every live file / note its expiry key again. */
    void resync() {
        try {
            int n = 0;
            for (int page = 0; ; page++) {
                var batch = files.findByStatusIn(java.util.List.of(StoredFile.Status.READY, StoredFile.Status.UPLOADING),
                        PageRequest.of(page, 500));
                for (StoredFile f : batch) {
                    if (!f.isPermanent()) {
                        schedule(Kind.FILE, f.getId(), f.getExpiresAt());
                        n++;
                    }
                }
                if (!batch.hasNext()) break;
            }
            for (Note note : notes.findByExpiresAtAfter(clock.instant())) { schedule(Kind.NOTE, note.getId(), note.getExpiresAt()); n++; }
            log.info("Redis expiry keys set for {} live items", n);
        } catch (RuntimeException e) {
            log.warn("Could not set every Redis expiry key (the database sweep still runs): {}", e.getMessage());
        }
    }
}
