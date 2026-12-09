package com.kai.flashcard.controller;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.request.CreateSetRequest;
import com.kai.flashcard.dto.request.PatchSetRequest;
import com.kai.flashcard.dto.request.ProgressRequest;
import com.kai.flashcard.dto.request.SharePermissionRequest;
import com.kai.flashcard.dto.request.ShareRequest;
import com.kai.flashcard.dto.request.UpdateSetRequest;
import com.kai.flashcard.dto.response.ProgressResponse;
import com.kai.flashcard.dto.response.RoundDetailResponse;
import com.kai.flashcard.dto.response.RoundResponse;
import com.kai.flashcard.dto.response.SetDetailResponse;
import com.kai.flashcard.dto.response.SetSavedResponse;
import com.kai.flashcard.dto.response.SetSummaryResponse;
import com.kai.flashcard.dto.response.ShareResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.Caller;
import com.kai.flashcard.service.FlagService;
import com.kai.flashcard.service.ProgressService;
import com.kai.flashcard.service.SetService;
import com.kai.flashcard.service.ShareService;
import com.kai.flashcard.service.StudyScopes;

/**
 * Sets + progress + sharing of the signed-in user. Access: SetAccessService (no access = 404).
 * <pre>
 * GET    /api/sets                        own sets + sets shared with me (with role, ownerEmail, correct count)
 * POST   /api/sets                        create a set (after importing / creating new)
 * GET    /api/sets/{id}                   whole set: questions with correct answers + my progress     (VIEW)
 * PUT    /api/sets/{id}                   replace the whole set, requires version                    (EDIT)
 * DELETE /api/sets/{id}                   delete the set                                             (owner)
 * PUT    /api/sets/{id}/progress          send batched progress                                      (VIEW)
 * DELETE /api/sets/{id}/progress          reset progress (current round saved to history)            (VIEW)
 * GET    /api/sets/{id}/rounds            finished rounds, newest first                              (VIEW)
 * GET    /api/sets/{id}/rounds/{r}        one round: summary + final answer of each question         (VIEW)
 * POST   /api/sets/{id}/rounds/delete   delete finished rounds from history, body [ids]           (VIEW)
 * POST   /api/sets/{id}/rounds/{r}/restore  current progress -> history, that round's answers become current (VIEW)
 * POST   /api/sets/{id}/shares            share with an email {email, permission: VIEW|EDIT}         (owner)
 * GET    /api/sets/{id}/shares            list of people it is shared with                           (owner)
 * PATCH  /api/sets/{id}/shares/{s}        change permission {permission}                             (owner)
 * DELETE /api/sets/{id}/shares/{s}        revoke: also deletes that person's progress + history      (owner)
 * DELETE /api/sets/{id}/shares/me         recipient leaves the set: deletes their own progress + history
 * </pre>
 */
@RestController
@RequestMapping("/api/sets")
public class SetController {

    private final SetService sets;
    private final ProgressService progress;
    private final ShareService shares;
    private final FlagService flags;
    private final StudyScopes scopes;

    public SetController(SetService sets, ProgressService progress, ShareService shares, FlagService flags,
                         StudyScopes scopes) {
        this.scopes = scopes;
        this.flags = flags;
        this.sets = sets;
        this.progress = progress;
        this.shares = shares;
    }

    @GetMapping
    public List<SetSummaryResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return sets.list(caller(jwt));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public SetDetailResponse create(@AuthenticationPrincipal Jwt jwt, @RequestBody CreateSetRequest req) {
        return sets.create(caller(jwt), req);
    }

    @GetMapping("/{id}")
    public SetDetailResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return sets.get(caller(jwt), id);
    }

    @PutMapping("/{id}")
    public SetDetailResponse update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                    @RequestBody UpdateSetRequest req) {
        return sets.update(caller(jwt), id, req);
    }

    /** Saves only the changed questions (see PatchSetRequest); answers with the new version, not the whole set. */
    @PatchMapping("/{id}")
    public SetSavedResponse patch(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                  @RequestBody PatchSetRequest req) {
        return sets.patch(caller(jwt), id, req);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        sets.delete(caller(jwt), id);
    }

    // ---------- progress + history ----------

    @PutMapping("/{id}/progress")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void saveProgress(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                             @RequestBody List<ProgressRequest> entries) {
        Caller c = caller(jwt);
        if (entries == null || entries.isEmpty()) return;   // nothing to save (no access check needed)
        try {
            progress.save(c, scopes.forSet(c, id), entries);
        } catch (DataIntegrityViolationException e) {
            // Two concurrent sends (e.g. 2 tabs) both inserting a new row for a question: retry once, now it is an update
            progress.save(c, scopes.forSet(c, id), entries);
        }
    }

    /** Reset progress: the current round is saved to history (unless ?save=false) and a new round starts. */
    @DeleteMapping("/{id}/progress")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetProgress(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                              @RequestParam(defaultValue = "true") boolean save) {
        Caller c = caller(jwt);
        progress.reset(c, scopes.forSet(c, id), save);
    }

    /** Flag a question for oneself (any role that can see the set). */
    @PutMapping("/{id}/flags/{questionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void flag(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID questionId) {
        Caller c = caller(jwt);
        flags.flag(c, scopes.forSet(c, id), questionId);
    }

    @DeleteMapping("/{id}/flags/{questionId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unflag(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID questionId) {
        Caller c = caller(jwt);
        flags.unflag(c, scopes.forSet(c, id), questionId);
    }

    @GetMapping("/{id}/rounds")
    public List<RoundResponse> rounds(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        Caller c = caller(jwt);
        return progress.rounds(c, scopes.forSet(c, id));
    }

    @GetMapping("/{id}/rounds/{roundId}")
    public RoundDetailResponse round(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                     @PathVariable UUID roundId) {
        Caller c = caller(jwt);
        return progress.round(c, scopes.forSet(c, id), roundId);
    }

    /** Deletes finished rounds from the history, body [ids] (the caller's own only). */
    @PostMapping("/{id}/rounds/delete")
    public Map<String, Integer> deleteRounds(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody List<UUID> ids) {
        Caller c = caller(jwt);
        return Map.of("deleted", progress.deleteRounds(c, scopes.forSet(c, id), ids));
    }

    /** Replaces the current progress with a finished round's answers (the current one is saved to history first). */
    @PostMapping("/{id}/rounds/{roundId}/restore")
    public Map<UUID, ProgressResponse> restoreRound(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                                    @PathVariable UUID roundId) {
        Caller c = caller(jwt);
        return progress.restore(c, scopes.forSet(c, id), roundId);
    }

    // ---------- sharing ----------

    @PostMapping("/{id}/shares")
    public ShareResponse share(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody ShareRequest req) {
        return shares.share(caller(jwt), id, req);
    }

    @GetMapping("/{id}/shares")
    public List<ShareResponse> shares(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return shares.list(caller(jwt), id);
    }

    @PatchMapping("/{id}/shares/{shareId}")
    public ShareResponse changePermission(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                          @PathVariable UUID shareId, @RequestBody SharePermissionRequest req) {
        return shares.changePermission(caller(jwt), id, shareId, req);
    }

    /** The recipient leaves the set (declared before /{shareId} so "me" is not parsed as a UUID). */
    @DeleteMapping("/{id}/shares/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        shares.leave(caller(jwt), id);
    }

    @DeleteMapping("/{id}/shares/{shareId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID shareId) {
        shares.revoke(caller(jwt), id, shareId);
    }

    private static Caller caller(Jwt jwt) {
        try {
            return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"), jwt.getClaimAsString("role"));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
