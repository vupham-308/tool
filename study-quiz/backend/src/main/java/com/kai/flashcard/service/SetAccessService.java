package com.kai.flashcard.service;

import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.SetShare;
import com.kai.flashcard.repository.QuestionSetRepository;
import com.kai.flashcard.repository.SetShareRepository;

/**
 * The single place deciding who may do what with a set. Every set / progress / history / sharing API goes through here.
 * <ul>
 *   <li>No access at all to the set: 404 (does not reveal whether the set exists).</li>
 *   <li>Can view but lacks the permission for the action (edit, manage sharing, delete): 403.</li>
 * </ul>
 */
@Service
public class SetAccessService {

    /** Check result: the set, the caller's role, the share row (null for the owner). */
    public record Access(QuestionSet set, SetRole role, SetShare share) {
    }

    private final QuestionSetRepository sets;
    private final SetShareRepository shares;

    public SetAccessService(QuestionSetRepository sets, SetShareRepository shares) {
        this.sets = sets;
        this.shares = shares;
    }

    /** Call inside a writable transaction: the recipient's first open binds their account to the share row. */
    @Transactional
    public Access require(Caller caller, UUID setId, SetRole.Need need) {
        QuestionSet set = sets.findById(setId).orElseThrow(SetAccessService::notFound);
        Access access;
        if (set.getOwnerId().equals(caller.userId())) {
            access = new Access(set, SetRole.OWNER, null);
        } else {
            SetShare share = caller.email() == null ? null
                    : shares.findBySetIdAndGranteeEmail(setId, caller.email()).orElse(null);
            if (share == null || (share.getGranteeUserId() != null && !share.getGranteeUserId().equals(caller.userId()))) {
                throw notFound();
            }
            if (share.getGranteeUserId() == null) share.bind(caller.userId());
            access = new Access(set, SetRole.of(share.getPermission()), share);
        }
        if (!access.role().allows(need)) {
            throw new ApiException(HttpStatus.FORBIDDEN, switch (need) {
                case EDIT -> "You can only view this set.";
                default -> "Only the owner of this set can do this.";
            });
        }
        return access;
    }

    static ApiException notFound() {
        return new ApiException(HttpStatus.NOT_FOUND, "Question set not found.");
    }
}
