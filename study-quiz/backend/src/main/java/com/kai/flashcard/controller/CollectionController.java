package com.kai.flashcard.controller;

import java.util.List;
import java.util.UUID;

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
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.request.CollectionRequest;
import com.kai.flashcard.dto.request.CollectionSetsRequest;
import com.kai.flashcard.dto.request.SharePermissionRequest;
import com.kai.flashcard.dto.request.ShareRequest;
import com.kai.flashcard.dto.response.CollectionResponse;
import com.kai.flashcard.dto.response.ShareResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.Caller;
import com.kai.flashcard.service.CollectionService;

/**
 * Groups of sets (signed in). Only the owner changes a group; people it is shared with can list and study it.
 * <pre>
 * GET    /api/collections                       my groups + groups shared with me (with their set ids, in order)
 * POST   /api/collections                       {name, kind}
 * PATCH  /api/collections/{id}                  {name}
 * DELETE /api/collections/{id}                  delete the group (its sets are kept)
 * PUT    /api/collections/{id}/sets             {setIds: [...]} the whole ordered list of sets
 * GET    /api/collections/{id}/shares           people it is shared with (owner)
 * POST   /api/collections/{id}/shares           {email, permission: VIEW | EDIT}
 * PATCH  /api/collections/{id}/shares/{shareId} {permission}
 * DELETE /api/collections/{id}/shares/{shareId} revoke
 * DELETE /api/collections/{id}/shares/me        leave a group shared with me
 * </pre>
 */
@RestController
@RequestMapping("/api/collections")
public class CollectionController {

    private final CollectionService groups;

    public CollectionController(CollectionService groups) {
        this.groups = groups;
    }

    @GetMapping
    public List<CollectionResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return groups.list(caller(jwt));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CollectionResponse create(@AuthenticationPrincipal Jwt jwt, @RequestBody CollectionRequest req) {
        return groups.create(caller(jwt), req);
    }

    @PatchMapping("/{id}")
    public CollectionResponse rename(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody CollectionRequest req) {
        return groups.rename(caller(jwt), id, req);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        groups.delete(caller(jwt), id);
    }

    @PutMapping("/{id}/sets")
    public CollectionResponse setSets(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                      @RequestBody CollectionSetsRequest req) {
        return groups.setSets(caller(jwt), id, req);
    }

    @GetMapping("/{id}/shares")
    public List<ShareResponse> shares(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return groups.shares(caller(jwt), id);
    }

    @PostMapping("/{id}/shares")
    public ShareResponse share(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody ShareRequest req) {
        return groups.share(caller(jwt), id, req);
    }

    @PatchMapping("/{id}/shares/{shareId}")
    public ShareResponse changePermission(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id,
                                          @PathVariable UUID shareId, @RequestBody SharePermissionRequest req) {
        return groups.changePermission(caller(jwt), id, shareId, req);
    }

    @DeleteMapping("/{id}/shares/me")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        groups.leave(caller(jwt), id);
    }

    @DeleteMapping("/{id}/shares/{shareId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @PathVariable UUID shareId) {
        groups.revoke(caller(jwt), id, shareId);
    }

    private static Caller caller(Jwt jwt) {
        try {
            return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"), jwt.getClaimAsString("role"));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
