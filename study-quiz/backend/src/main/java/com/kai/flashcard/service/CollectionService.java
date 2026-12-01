package com.kai.flashcard.service;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.CollectionRequest;
import com.kai.flashcard.dto.request.CollectionSetsRequest;
import com.kai.flashcard.dto.request.SharePermissionRequest;
import com.kai.flashcard.dto.request.ShareRequest;
import com.kai.flashcard.dto.response.CollectionResponse;
import com.kai.flashcard.dto.response.ShareResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.Collection;
import com.kai.flashcard.model.CollectionSet;
import com.kai.flashcard.model.CollectionShare;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.SharePermission;
import com.kai.flashcard.repository.CollectionRepository;
import com.kai.flashcard.repository.CollectionSetRepository;
import com.kai.flashcard.repository.CollectionShareRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Groups of sets ("PRM393 – all exams"). Only links: a set can be in many groups; deleting a group or removing a set
 * from it never deletes the set. Only the owner changes a group (name, sets, sharing).
 *
 * <p>Sharing a group gives the recipient the chosen permission on the sets of the group that the group's owner owns
 * (rule enforced in {@link SetAccessService}); someone else's set in the group stays locked for them. Revoking / leaving
 * keeps the recipient's progress (it simply cannot be seen without access; a direct share of a set is not affected).</p>
 */
@Service
public class CollectionService {

    /** Most sets in one group. */
    static final int MAX_SETS = 500;
    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final int MAX_EMAIL = 254;

    private final CollectionRepository groups;
    private final CollectionSetRepository members;
    private final CollectionShareRepository shares;
    private final SetAccessService access;
    private final AppProperties.Limits limits;
    private final Clock clock;
    private final UserDirectory directory;

    public CollectionService(CollectionRepository groups, CollectionSetRepository members, CollectionShareRepository shares,
                             SetAccessService access, AppProperties props, Clock clock, UserDirectory directory) {
        this.directory = directory;
        this.groups = groups;
        this.members = members;
        this.shares = shares;
        this.access = access;
        this.limits = props.limits();
        this.clock = clock;
    }

    /** The caller's role on a group. */
    private record GroupAccess(Collection group, SetRole role, CollectionShare share) {
    }

    /* ---------------- library ---------------- */

    /** Own groups + groups shared with me, most recently changed first. */
    @Transactional
    public List<CollectionResponse> list(Caller caller) {
        List<Collection> all = new ArrayList<>(groups.findByOwnerIdOrderByUpdatedAtDesc(caller.userId()));
        Map<UUID, SetRole> roles = all.stream().collect(Collectors.toMap(Collection::getId, g -> SetRole.OWNER));
        if (caller.email() != null) {
            List<CollectionShare> mine = shares.findForGrantee(caller.email(), caller.userId());
            for (CollectionShare s : mine) {
                if (s.getGranteeUserId() == null) s.bind(caller.userId());
                roles.merge(s.getCollectionId(), SetRole.of(s.getPermission()), SetRole::strongest);
            }
            groups.findAllById(mine.stream().map(CollectionShare::getCollectionId).distinct().toList()).stream()
                    .filter(g -> !g.getOwnerId().equals(caller.userId()))
                    .forEach(all::add);
        }
        all.sort(Comparator.comparing(Collection::getUpdatedAt).reversed());
        Map<UUID, List<UUID>> setIds = members.findByCollectionIdInOrderByPositionAsc(all.stream().map(Collection::getId).toList())
                .stream().collect(Collectors.groupingBy(CollectionSet::getCollectionId,
                        Collectors.mapping(CollectionSet::getSetId, Collectors.toList())));
        return all.stream().map(g -> view(g, roles.get(g.getId()), setIds.getOrDefault(g.getId(), List.of()))).toList();
    }

    @Transactional
    public CollectionResponse create(Caller caller, CollectionRequest req) {
        if (req == null) throw bad("The request body is empty.");
        String name = QuestionRules.setName(req.name());
        if (groups.countByOwnerId(caller.userId()) >= limits.maxSetsPerUser()) {
            throw new ApiException(HttpStatus.CONFLICT, "You have reached the limit of " + limits.maxSetsPerUser() + " groups.");
        }
        Collection g = groups.save(new Collection(UuidV8.next(), caller.userId(), caller.email(), name,
                SetKind.of(req.kind()), clock.instant()));
        return view(g, SetRole.OWNER, List.of());
    }

    @Transactional
    public CollectionResponse rename(Caller caller, UUID id, CollectionRequest req) {
        Collection g = require(caller, id, true).group();
        g.rename(QuestionRules.setName(req == null ? null : req.name()), clock.instant());
        return view(g, SetRole.OWNER, setIds(id));
    }

    /** Deletes the group, its links and shares. The sets themselves are kept. */
    @Transactional
    public void delete(Caller caller, UUID id) {
        Collection g = require(caller, id, true).group();
        members.deleteByCollectionId(id);
        shares.deleteByCollectionId(id);
        groups.delete(g);
    }

    /**
     * Replaces the group's sets (in this order). Each set must be one the owner can open and of the group's kind.
     * Someone else's set can be added (it is in the owner's library), but it is never passed on to people the group
     * is shared with.
     */
    @Transactional
    public CollectionResponse setSets(Caller caller, UUID id, CollectionSetsRequest req) {
        Collection g = require(caller, id, true).group();
        List<UUID> ids = new ArrayList<>(new LinkedHashSet<>(req == null || req.setIds() == null ? List.<UUID>of() : req.setIds()));
        if (ids.size() > MAX_SETS) throw bad("A group can have at most " + MAX_SETS + " sets.");
        for (UUID setId : ids) {
            QuestionSet s = access.require(caller, setId, SetRole.Need.VIEW).set();
            if (s.getKind() != g.getKind()) throw bad("Set \"" + s.getName() + "\" is not the same kind as this group.");
        }
        members.deleteByCollectionId(id);
        List<CollectionSet> rows = new ArrayList<>(ids.size());
        for (int i = 0; i < ids.size(); i++) rows.add(new CollectionSet(UuidV8.next(), id, ids.get(i), i));
        members.saveAll(rows);
        g.touch(clock.instant());
        return view(g, SetRole.OWNER, ids);
    }

    /* ---------------- sharing ---------------- */

    @Transactional
    public List<ShareResponse> shares(Caller caller, UUID id) {
        require(caller, id, true);
        return shares.findByCollectionIdOrderByCreatedAtAsc(id).stream().map(ShareResponse::from).toList();
    }

    /** Shares with an email; an email already shared only gets its permission changed. */
    @Transactional
    public ShareResponse share(Caller caller, UUID id, ShareRequest req) {
        Collection g = require(caller, id, true).group();
        if (req == null) throw bad("The request body is empty.");
        String email = normalizeEmail(req.email());
        SharePermission permission = requirePermission(req.permission());
        if (email.equals(caller.email()) || email.equalsIgnoreCase(g.getOwnerEmail())) {
            throw bad("You cannot share a group with yourself.");
        }
        CollectionShare share = shares.findByCollectionIdAndGranteeEmail(id, email).orElse(null);
        if (share != null) {
            share.changePermission(permission, clock.instant());
        } else {
            if (shares.countByCollectionId(id) >= limits.maxSharesPerSet()) {
                throw new ApiException(HttpStatus.CONFLICT, "A group can be shared with at most " + limits.maxSharesPerSet() + " accounts.");
            }
            directory.requireAccount(email);
            share = shares.save(new CollectionShare(UuidV8.next(), id, email, permission, clock.instant()));
        }
        return ShareResponse.from(share);
    }

    @Transactional
    public ShareResponse changePermission(Caller caller, UUID id, UUID shareId, SharePermissionRequest req) {
        require(caller, id, true);
        CollectionShare share = owned(id, shareId);
        share.changePermission(requirePermission(req == null ? null : req.permission()), clock.instant());
        return ShareResponse.from(share);
    }

    @Transactional
    public void revoke(Caller caller, UUID id, UUID shareId) {
        require(caller, id, true);
        shares.delete(owned(id, shareId));
    }

    /** The recipient leaves a group shared with them (sets shared with them directly are not affected). */
    @Transactional
    public void leave(Caller caller, UUID id) {
        GroupAccess a = require(caller, id, false);
        if (a.share() == null) throw bad("The owner cannot leave their own group. Delete it instead.");
        shares.delete(a.share());
    }

    /* ---------------- helpers ---------------- */

    /** Owner, or (when !ownerOnly) someone the group is shared with; otherwise 404 / 403. */
    private GroupAccess require(Caller caller, UUID id, boolean ownerOnly) {
        Collection g = groups.findById(id).orElseThrow(CollectionService::notFound);
        if (g.getOwnerId().equals(caller.userId())) return new GroupAccess(g, SetRole.OWNER, null);
        CollectionShare share = caller.email() == null ? null
                : shares.findByCollectionIdAndGranteeEmail(id, caller.email()).orElse(null);
        if (share == null || (share.getGranteeUserId() != null && !share.getGranteeUserId().equals(caller.userId()))) {
            throw notFound();
        }
        if (share.getGranteeUserId() == null) share.bind(caller.userId());
        if (ownerOnly) throw new ApiException(HttpStatus.FORBIDDEN, "Only the owner of this group can do this.");
        return new GroupAccess(g, SetRole.of(share.getPermission()), share);
    }

    private List<UUID> setIds(UUID id) {
        return members.findByCollectionIdOrderByPositionAsc(id).stream().map(CollectionSet::getSetId).toList();
    }

    private static CollectionResponse view(Collection g, SetRole role, List<UUID> setIds) {
        return new CollectionResponse(g.getId(), g.getName(), g.getKind(), role, g.getOwnerEmail(), setIds,
                g.getCreatedAt(), g.getUpdatedAt());
    }

    private CollectionShare owned(UUID id, UUID shareId) {
        return shares.findByIdAndCollectionId(shareId, id)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Share not found."));
    }

    private static String normalizeEmail(String raw) {
        String email = raw == null ? "" : raw.strip().toLowerCase(Locale.ROOT);
        if (email.isEmpty()) throw bad("Email is required.");
        if (email.length() > MAX_EMAIL || !EMAIL.matcher(email).matches()) throw bad("Invalid email address.");
        return email;
    }

    private static SharePermission requirePermission(SharePermission p) {
        if (p == null) throw bad("Permission is required (VIEW or EDIT).");
        return p;
    }

    private static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Group not found.");
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
