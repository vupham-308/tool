package com.kai.flashcard.service;

import java.time.Clock;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.SharePermissionRequest;
import com.kai.flashcard.dto.request.ShareRequest;
import com.kai.flashcard.dto.response.ShareResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.SetShare;
import com.kai.flashcard.model.SharePermission;
import com.kai.flashcard.repository.ProgressHistoryRepository;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionFlagRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.repository.SetShareRepository;
import com.kai.flashcard.repository.TestAnswerRepository;
import com.kai.flashcard.repository.TestAttemptRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Shares a set with other accounts by email (managed by the owner only). Recipients have their own progress + history;
 * the owner cannot see their progress. Revoking access / the recipient leaving = deletes all of that person's progress
 * and history for this set (the UI must ask for confirmation before calling).
 */
@Service
public class ShareService {

    private static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
    private static final int MAX_EMAIL = 254;

    private final SetAccessService access;
    private final SetShareRepository shares;
    private final QuestionProgressRepository progress;
    private final QuestionFlagRepository flags;
    private final SubsetService subsets;
    private final ProgressRoundRepository rounds;
    private final ProgressHistoryRepository history;
    private final AppProperties.Limits limits;
    private final Clock clock;
    private final UserDirectory directory;
    private final TestAttemptRepository tests;
    private final TestAnswerRepository testAnswers;

    public ShareService(SetAccessService access, SetShareRepository shares, QuestionProgressRepository progress,
                        ProgressRoundRepository rounds, ProgressHistoryRepository history, AppProperties props,
                        Clock clock, UserDirectory directory, QuestionFlagRepository flags, SubsetService subsets,
                        TestAttemptRepository tests, TestAnswerRepository testAnswers) {
        this.tests = tests;
        this.testAnswers = testAnswers;
        this.flags = flags;
        this.subsets = subsets;
        this.directory = directory;
        this.access = access;
        this.shares = shares;
        this.progress = progress;
        this.rounds = rounds;
        this.history = history;
        this.limits = props.limits();
        this.clock = clock;
    }

    /** Shares with an email; an email already shared only gets its permission changed (keeps the bound account). */
    @Transactional
    public ShareResponse share(Caller caller, UUID setId, ShareRequest req) {
        QuestionSet set = access.require(caller, setId, SetRole.Need.OWNER).set();
        if (req == null) throw bad("The request body is empty.");
        String email = normalizeEmail(req.email());
        SharePermission permission = requirePermission(req.permission());
        if (email.equals(caller.email()) || email.equalsIgnoreCase(set.getOwnerEmail())) {
            throw bad("You cannot share a set with yourself.");
        }

        SetShare share = shares.findBySetIdAndGranteeEmail(setId, email).orElse(null);
        if (share != null) {
            share.changePermission(permission, clock.instant());
        } else {
            if (shares.countBySetId(setId) >= limits.maxSharesPerSet()) {
                throw new ApiException(HttpStatus.CONFLICT, "A set can be shared with at most " + limits.maxSharesPerSet() + " accounts.");
            }
            directory.requireAccount(email);
            share = shares.save(new SetShare(UuidV8.next(), setId, email, permission, clock.instant()));
        }
        return ShareResponse.from(share);
    }

    @Transactional
    public List<ShareResponse> list(Caller caller, UUID setId) {
        access.require(caller, setId, SetRole.Need.OWNER);
        return shares.findBySetIdOrderByCreatedAtAsc(setId).stream().map(ShareResponse::from).toList();
    }

    @Transactional
    public ShareResponse changePermission(Caller caller, UUID setId, UUID shareId, SharePermissionRequest req) {
        access.require(caller, setId, SetRole.Need.OWNER);
        SetShare share = owned(setId, shareId);
        share.changePermission(requirePermission(req == null ? null : req.permission()), clock.instant());
        return ShareResponse.from(share);
    }

    /** The owner revokes access: deletes the share row + all of that person's progress and history for this set. */
    @Transactional
    public void revoke(Caller caller, UUID setId, UUID shareId) {
        access.require(caller, setId, SetRole.Need.OWNER);
        remove(owned(setId, shareId));
    }

    /** The recipient leaves the set: same as a revoke (deletes their own progress + history). The owner cannot "leave". */
    @Transactional
    public void leave(Caller caller, UUID setId) {
        SetAccessService.Access a = access.require(caller, setId, SetRole.Need.VIEW);
        if (a.role() == SetRole.OWNER) throw bad("The owner cannot leave their own set. Delete it instead.");
        if (a.share() == null) throw bad("You see this set through a shared group. Leave the group instead.");
        remove(a.share());
    }

    private void remove(SetShare share) {
        UUID userId = share.getGranteeUserId();
        if (userId != null) {   // never opened the set, so no data yet
            history.deleteByUserIdAndSetId(userId, share.getSetId());   // before rounds: the delete query relies on round ids
            rounds.deleteByUserIdAndSetId(userId, share.getSetId());
            progress.deleteByUserIdAndSetId(userId, share.getSetId());
            testAnswers.deleteByUserIdAndSetId(userId, share.getSetId());   // before the tests
            tests.deleteByUserIdAndSetId(userId, share.getSetId());
            flags.deleteByUserIdAndSetId(userId, share.getSetId());
            subsets.accessLost(userId, share.getSetId());
        }
        shares.delete(share);
    }

    private SetShare owned(UUID setId, UUID shareId) {
        return shares.findByIdAndSetId(shareId, setId)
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

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
