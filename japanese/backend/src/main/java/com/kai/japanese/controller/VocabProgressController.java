package com.kai.japanese.controller;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.UUID;

import org.hibernate.exception.ConstraintViolationException;
import org.springframework.dao.ConcurrencyFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.model.VocabProgress;

import jakarta.persistence.EntityManager;
import jakarta.persistence.OptimisticLockException;
import jakarta.persistence.PersistenceContext;

@RestController
@RequestMapping("/api/vocab-progress/{lesson}")
public class VocabProgressController {
    @PersistenceContext
    private EntityManager entityManager;
    private final TransactionTemplate transaction;

    public VocabProgressController(TransactionTemplate transaction) {
        this.transaction = transaction;
    }

    public record Snapshot(long revision, int schemaVersion, JsonNode state, Instant updatedAt) {}
    public record SaveRequest(Long revision, int schemaVersion, JsonNode state) {}

    @GetMapping
    public ResponseEntity<Snapshot> get(@AuthenticationPrincipal Jwt jwt, @PathVariable int lesson) {
        var key = key(jwt, lesson);
        return reply(HttpStatus.OK, read(key));
    }

    @PutMapping
    public ResponseEntity<Snapshot> put(@AuthenticationPrincipal Jwt jwt, @PathVariable int lesson,
                                        @RequestBody SaveRequest request) {
        var key = key(jwt, lesson);
        validate(request);
        try {
            return transaction.execute(status -> {
                var row = entityManager.find(VocabProgress.class, key);
                var current = snapshot(row);
                // A retried request whose response was lost is already saved.
                if (request.state().equals(current.state()) && request.schemaVersion() == current.schemaVersion()) {
                    return reply(HttpStatus.OK, current);
                }
                if (request.revision() != current.revision()) return reply(HttpStatus.CONFLICT, current);

                boolean create = row == null;
                if (create) row = new VocabProgress(key);
                row.update(request.schemaVersion(), request.state());
                if (create) entityManager.persist(row);
                entityManager.flush();
                return reply(HttpStatus.OK, snapshot(row));
            });
        } catch (ConcurrencyFailureException | OptimisticLockException | DataIntegrityViolationException
                 | ConstraintViolationException conflict) {
            // Re-read after the competing transaction committed and this transaction rolled back.
            var current = read(key);
            if (current.revision() == request.revision()) throw conflict;
            var status = request.state().equals(current.state()) ? HttpStatus.OK : HttpStatus.CONFLICT;
            return reply(status, current);
        }
    }

    private Snapshot read(VocabProgress.Key key) {
        return transaction.execute(status -> snapshot(entityManager.find(VocabProgress.class, key)));
    }

    private static Snapshot snapshot(VocabProgress row) {
        return row == null ? new Snapshot(0, 1, null, null)
                : new Snapshot(row.revision(), row.schemaVersion(), row.state(), row.updatedAt());
    }

    private static ResponseEntity<Snapshot> reply(HttpStatus status, Snapshot snapshot) {
        return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).body(snapshot);
    }

    private static VocabProgress.Key key(Jwt jwt, int lesson) {
        if (lesson < 33 || lesson > 40) throw new ApiException(HttpStatus.NOT_FOUND, "Vocabulary sync is available for Lessons 33–40.");
        try {
            return new VocabProgress.Key(UUID.fromString(jwt.getSubject()), lesson);
        } catch (RuntimeException invalid) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }

    private static void validate(SaveRequest request) {
        JsonNode state = request.state();
        if (request.revision() == null || request.revision() < 0 || request.schemaVersion() != 1
                || state == null || !state.isObject() || !state.path("runs").isObject()
                || !state.path("stats").isObject() || !state.path("days").isObject()
                || !state.path("prefs").isObject() || !state.path("stars").isArray()
                || !state.path("guidedDone").isBoolean()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid vocabulary progress.");
        }
        if (state.toString().getBytes(StandardCharsets.UTF_8).length > 512 * 1024) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Vocabulary progress is too large.");
        }
    }
}
