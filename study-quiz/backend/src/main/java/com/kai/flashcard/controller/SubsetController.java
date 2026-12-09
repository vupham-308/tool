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
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.request.ProgressRequest;
import com.kai.flashcard.dto.request.SubsetRequest;
import com.kai.flashcard.dto.response.ProgressResponse;
import com.kai.flashcard.dto.response.RoundDetailResponse;
import com.kai.flashcard.dto.response.RoundResponse;
import com.kai.flashcard.dto.response.SubsetDetailResponse;
import com.kai.flashcard.dto.response.SubsetSummaryResponse;
import com.kai.flashcard.service.Caller;
import com.kai.flashcard.service.FlagService;
import com.kai.flashcard.service.ProgressService;
import com.kai.flashcard.service.StudyScopes;
import com.kai.flashcard.service.SubsetService;

/**
 * Subsets of a set (personal lists of the parent's questions). Listed / created from the parent
 * (/api/sets/{id}/subsets), then studied by their own id (/api/subsets/{id}/…) with their own progress, flags, history.
 */
@RestController
@RequestMapping("/api")
public class SubsetController {

    private final SubsetService subsets;
    private final ProgressService progress;
    private final FlagService flags;
    private final StudyScopes scopes;

    public SubsetController(SubsetService subsets, ProgressService progress, FlagService flags, StudyScopes scopes) {
        this.subsets = subsets;
        this.progress = progress;
        this.flags = flags;
        this.scopes = scopes;
    }

    @GetMapping("/sets/{parentId}/subsets")
    public List<SubsetSummaryResponse> list(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID parentId) {
        return subsets.list(caller(jwt), parentId);
    }

    @PostMapping("/sets/{parentId}/subsets")
    @ResponseStatus(HttpStatus.CREATED)
    public SubsetDetailResponse create(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID parentId,
                                       @RequestBody SubsetRequest req) {
        return subsets.create(caller(jwt), parentId, req);
    }

    @GetMapping("/subsets/{id}")
    public SubsetDetailResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return subsets.get(caller(jwt), id);
    }

    @PutMapping("/subsets/{id}")
    public SubsetDetailResponse update(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody SubsetRequest req) {
        return subsets.update(caller(jwt), id, req);
    }

    @DeleteMapping("/subsets/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        subsets.delete(caller(jwt), id);
    }

    // ---------- the subset's own progress, history, flags (ids = the subset's item ids) ----------

    @PutMapping("/subsets/{id}/progress")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void saveProgress(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                             @RequestBody List<ProgressRequest> entries) {
        Caller c = caller(jwt);
        if (entries == null || entries.isEmpty()) return;   // nothing to save (no access check needed)
        try {
            progress.save(c, scopes.forSubset(c, id), entries);
        } catch (DataIntegrityViolationException e) {
            progress.save(c, scopes.forSubset(c, id), entries);   // 2 tabs inserting the same row: now it is an update
        }
    }

    @DeleteMapping("/subsets/{id}/progress")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetProgress(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                              @RequestParam(defaultValue = "true") boolean save) {
        Caller c = caller(jwt);
        progress.reset(c, scopes.forSubset(c, id), save);
    }

    @GetMapping("/subsets/{id}/rounds")
    public List<RoundResponse> rounds(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        Caller c = caller(jwt);
        return progress.rounds(c, scopes.forSubset(c, id));
    }

    @GetMapping("/subsets/{id}/rounds/{roundId}")
    public RoundDetailResponse round(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID roundId) {
        Caller c = caller(jwt);
        return progress.round(c, scopes.forSubset(c, id), roundId);
    }

    /** Deletes finished rounds from the history, body [ids] (the caller's own only). */
    @PostMapping("/subsets/{id}/rounds/delete")
    public Map<String, Integer> deleteRounds(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody List<UUID> ids) {
        Caller c = caller(jwt);
        return Map.of("deleted", progress.deleteRounds(c, scopes.forSubset(c, id), ids));
    }

    @PostMapping("/subsets/{id}/rounds/{roundId}/restore")
    public Map<UUID, ProgressResponse> restoreRound(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                                    @PathVariable UUID roundId) {
        Caller c = caller(jwt);
        return progress.restore(c, scopes.forSubset(c, id), roundId);
    }

    @PutMapping("/subsets/{id}/flags/{itemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void flag(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID itemId) {
        Caller c = caller(jwt);
        flags.flag(c, scopes.forSubset(c, id), itemId);
    }

    @DeleteMapping("/subsets/{id}/flags/{itemId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void unflag(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID itemId) {
        Caller c = caller(jwt);
        flags.unflag(c, scopes.forSubset(c, id), itemId);
    }

    private static Caller caller(Jwt jwt) {
        return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"), jwt.getClaimAsString("role"));
    }
}
