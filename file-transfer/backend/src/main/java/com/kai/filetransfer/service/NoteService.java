package com.kai.filetransfer.service;

import java.time.Clock;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.Note;
import com.kai.filetransfer.repository.NoteRepository;
import com.kai.filetransfer.util.UuidV8;

/**
 * Text notes of "My file": each account sees only its own, on every device it signs in to; expired notes are deleted.
 * Verified accounts only (VERIFIED_USER / ADMIN, enforced in SecurityConfig), like the R2 files.
 */
@Service
public class NoteService {

    private static final Logger log = LoggerFactory.getLogger(NoteService.class);
    /** Longest note (characters). */
    public static final int MAX_TEXT = 20_000;
    /** Live notes one account may keep. */
    public static final int MAX_NOTES = 200;

    private final NoteRepository repo;
    private final AppProperties props;
    private final Clock clock;

    /** Redis expiry keys when app.expiry.redis=true; otherwise only the database sweep. */
    private ExpiryScheduler expiry = ExpiryScheduler.NONE;

    private org.springframework.beans.factory.ObjectProvider<ExpiryScheduler> expiryProvider;

    /** Resolved when first used (no cycle with RedisExpiry's listener); absent bean = no Redis expiry. */
    @org.springframework.beans.factory.annotation.Autowired
    void setExpiryProvider(org.springframework.beans.factory.ObjectProvider<ExpiryScheduler> p) {
        this.expiryProvider = p;
    }

    /** For tests. */
    void setExpiry(ExpiryScheduler expiry) {
        this.expiry = expiry;
    }

    private ExpiryScheduler expiry() {
        ExpiryScheduler e = expiryProvider == null ? null : expiryProvider.getIfAvailable();
        return e != null ? e : expiry;
    }

    @org.springframework.beans.factory.annotation.Autowired
    public NoteService(NoteRepository repo, AppProperties props) {
        this(repo, props, Clock.systemUTC());
    }

    NoteService(NoteRepository repo, AppProperties props, Clock clock) {
        this.repo = repo;
        this.props = props;
        this.clock = clock;
    }

    @Transactional(readOnly = true)
    public List<Note> mine(UUID owner) {
        return repo.findLive(owner, clock.instant());
    }

    @Transactional
    public Note create(UUID owner, String text, Long retentionMinutes) {
        if (text == null || text.isBlank()) throw bad("Text is required.");
        if (text.length() > MAX_TEXT) throw bad("A note can have at most " + MAX_TEXT + " characters.");
        long minutes = retention(retentionMinutes);
        Instant now = clock.instant();
        if (repo.countLive(owner, now) >= MAX_NOTES) {
            throw new ApiException(HttpStatus.CONFLICT, "You can keep at most " + MAX_NOTES + " notes. Delete some first.");
        }
        Note n = repo.save(new Note(UuidV8.next(), owner, text, now, minutes));
        expiry().schedule(ExpiryScheduler.Kind.NOTE, n.getId(), n.getExpiresAt());
        return n;
    }

    /** Keep for retentionMinutes from now. */
    @Transactional
    public Note extend(UUID owner, UUID id, Long retentionMinutes) {
        Note n = own(owner, id);
        n.keep(retention(retentionMinutes), clock.instant());
        expiry().schedule(ExpiryScheduler.Kind.NOTE, n.getId(), n.getExpiresAt());
        return n;
    }

    @Transactional
    public void delete(UUID owner, UUID id) {
        repo.delete(own(owner, id));
        expiry().cancel(ExpiryScheduler.Kind.NOTE, id);
    }

    /** Its Redis expiry key just expired: delete the note if it really expired (extended meanwhile = new key). */
    @Transactional
    public void expireOne(UUID id) {
        Note n = repo.findById(id).orElse(null);
        if (n == null) return;
        if (n.getExpiresAt().isAfter(clock.instant().plusSeconds(1))) {
            expiry().schedule(ExpiryScheduler.Kind.NOTE, id, n.getExpiresAt());
            return;
        }
        repo.delete(n);
    }

    /** Safety net (every app.expiry.sweep-interval): delete expired notes a missed Redis event left. */
    @Scheduled(fixedDelayString = "${app.expiry.sweep-interval:PT1M}", initialDelay = 45_000)
    @Transactional
    public void sweep() {
        int n = repo.deleteExpired(clock.instant());
        if (n > 0) log.info("Deleted {} expired notes", n);
    }

    private Note own(UUID owner, UUID id) {
        return repo.findById(id)
                .filter(n -> n.getOwnerId().equals(owner) && n.getExpiresAt().isAfter(clock.instant()))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Note not found."));
    }

    private long retention(Long minutes) {
        long max = props.storage().maxRetention().toMinutes();
        if (minutes == null || minutes < 1) throw bad("Choose how long to keep it.");
        if (minutes > max) throw bad("A note can be kept at most " + max + " minutes.");
        return minutes;
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
