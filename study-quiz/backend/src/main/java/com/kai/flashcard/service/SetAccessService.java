package com.kai.flashcard.service;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.CollectionShare;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.SetShare;
import com.kai.flashcard.repository.CollectionShareRepository;
import com.kai.flashcard.repository.QuestionSetRepository;
import com.kai.flashcard.repository.SetShareRepository;

/**
 * The single place deciding who may do what with a set. Every set / progress / history / sharing API goes through here.
 * <p>The caller's role is the strongest of:</p>
 * <ul>
 *   <li>owner of the set;</li>
 *   <li>the set shared with them directly ({@link SetShare});</li>
 *   <li>a group shared with them ({@link CollectionShare}) that contains the set, when the group's owner also owns the
 *       set. A group never passes on a set its owner only got shared: no re-sharing someone else's set.</li>
 * </ul>
 * <ul>
 *   <li>No access at all to the set: 404 (does not reveal whether the set exists).</li>
 *   <li>Can view but lacks the permission for the action (edit, manage sharing, delete): 403.</li>
 * </ul>
 */
@Service
public class SetAccessService {

    /** Check result: the set, the caller's role, the direct share row (null for the owner / access through a group only). */
    public record Access(QuestionSet set, SetRole role, SetShare share) {
    }

    private final QuestionSetRepository sets;
    private final SetShareRepository shares;
    private final CollectionShareRepository groupShares;

    public SetAccessService(QuestionSetRepository sets, SetShareRepository shares, CollectionShareRepository groupShares) {
        this.sets = sets;
        this.shares = shares;
        this.groupShares = groupShares;
    }

    /** Call inside a writable transaction: the recipient's first open binds their account to the share rows. */
    @Transactional
    public Access require(Caller caller, UUID setId, SetRole.Need need) {
        QuestionSet set = sets.findById(setId).orElseThrow(SetAccessService::notFound);
        Access access;
        if (set.getOwnerId().equals(caller.userId())) {
            access = new Access(set, SetRole.OWNER, null);
        } else {
            if (caller.email() == null) throw notFound();
            SetShare share = shares.findBySetIdAndGranteeEmail(setId, caller.email()).orElse(null);
            if (share != null && share.getGranteeUserId() != null && !share.getGranteeUserId().equals(caller.userId())) {
                share = null;   // shared with an older account that had this email
            }
            SetRole role = null;
            if (share != null) {
                if (share.getGranteeUserId() == null) share.bind(caller.userId());
                role = SetRole.of(share.getPermission());
            }
            role = SetRole.strongest(role, viaGroups(caller, setId));
            if (role == null) throw notFound();
            access = new Access(set, role, share);
        }
        if (!access.role().allows(need)) {
            throw new ApiException(HttpStatus.FORBIDDEN, switch (need) {
                case EDIT -> "You can only view this set.";
                default -> "Only the owner of this set can do this.";
            });
        }
        return access;
    }

    /** Strongest role given by groups shared with the caller (null = none). Binds unbound group shares. */
    private SetRole viaGroups(Caller caller, UUID setId) {
        List<CollectionShare> found = groupShares.findGrantingSet(setId, caller.email(), caller.userId());
        SetRole role = null;
        for (CollectionShare s : found) {
            if (s.getGranteeUserId() == null) s.bind(caller.userId());
            role = SetRole.strongest(role, SetRole.of(s.getPermission()));
        }
        return role;
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Question set not found.");
    }
}
