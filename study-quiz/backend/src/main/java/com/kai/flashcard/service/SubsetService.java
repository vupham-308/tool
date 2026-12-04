package com.kai.flashcard.service;

import java.time.Clock;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.SubsetRequest;
import com.kai.flashcard.dto.response.ProgressResponse;
import com.kai.flashcard.dto.response.QuestionResponse;
import com.kai.flashcard.dto.response.SubsetDetailResponse;
import com.kai.flashcard.dto.response.SubsetSummaryResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionProgress;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.Subset;
import com.kai.flashcard.model.SubsetItem;
import com.kai.flashcard.repository.CorrectCount;
import com.kai.flashcard.repository.ProgressHistoryRepository;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionFlagRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.repository.QuestionRepository;
import com.kai.flashcard.repository.SubsetItemRepository;
import com.kai.flashcard.repository.SubsetRepository;
import com.kai.flashcard.repository.TestAnswerRepository;
import com.kai.flashcard.repository.TestAttemptRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Subsets ("bộ con"): a personal list of questions picked from a parent set. The content always comes from the
 * parent (edits there show up at once; a question deleted there leaves every subset). Progress, flags and history
 * of a subset are its own (keyed by the subset id and its item ids). Only the owner sees a subset, and only while
 * they can still see the parent; losing the parent (deleted, access revoked, left) deletes their subsets.
 */
@Service
public class SubsetService {

    /** Subsets one person can have per parent set. */
    public static final int MAX_PER_PARENT = 50;

    private final SetAccessService access;
    private final StudyScopes scopes;
    private final SubsetRepository subsets;
    private final SubsetItemRepository items;
    private final QuestionRepository questions;
    private final QuestionProgressRepository progress;
    private final QuestionFlagRepository flags;
    private final ProgressRoundRepository rounds;
    private final ProgressHistoryRepository history;
    private final AppProperties.Limits limits;
    private final Clock clock;
    private final TestAttemptRepository tests;
    private final TestAnswerRepository testAnswers;

    public SubsetService(SetAccessService access, StudyScopes scopes, SubsetRepository subsets, SubsetItemRepository items,
                         QuestionRepository questions, QuestionProgressRepository progress, QuestionFlagRepository flags,
                         ProgressRoundRepository rounds, ProgressHistoryRepository history, AppProperties props,
                         Clock clock, TestAttemptRepository tests, TestAnswerRepository testAnswers) {
        this.tests = tests;
        this.testAnswers = testAnswers;
        this.access = access;
        this.scopes = scopes;
        this.subsets = subsets;
        this.items = items;
        this.questions = questions;
        this.progress = progress;
        this.flags = flags;
        this.rounds = rounds;
        this.history = history;
        this.limits = props.limits();
        this.clock = clock;
    }

    /** The caller's subsets of a set they can see, oldest first. */
    @Transactional
    public List<SubsetSummaryResponse> list(Caller caller, UUID parentId) {
        access.require(caller, parentId, SetRole.Need.VIEW);
        List<Subset> mine = subsets.findByParentIdAndOwnerIdOrderByCreatedAtAsc(parentId, caller.userId());
        if (mine.isEmpty()) return List.of();
        Map<UUID, Long> sizes = items.findBySubsetIdIn(mine.stream().map(Subset::getId).toList()).stream()
                .collect(Collectors.groupingBy(SubsetItem::getSubsetId, Collectors.counting()));
        Map<UUID, Long> correct = progress.countCorrectBySet(caller.userId()).stream()
                .collect(Collectors.toMap(CorrectCount::setId, CorrectCount::count));
        return mine.stream().map(s -> new SubsetSummaryResponse(s.getId(), parentId, s.getName(),
                sizes.getOrDefault(s.getId(), 0L).intValue(), correct.getOrDefault(s.getId(), 0L),
                s.getCreatedAt(), s.getUpdatedAt())).toList();
    }

    @Transactional
    public SubsetDetailResponse create(Caller caller, UUID parentId, SubsetRequest req) {
        access.require(caller, parentId, SetRole.Need.VIEW);
        if (req == null) throw bad("The request body is empty.");
        if (subsets.countByParentIdAndOwnerId(parentId, caller.userId()) >= MAX_PER_PARENT) {
            throw new ApiException(HttpStatus.CONFLICT, "A set can have at most " + MAX_PER_PARENT + " subsets per person.");
        }
        String name = QuestionRules.setName(req.name());
        List<UUID> ids = questionIds(parentId, req.questionIds());
        Subset s = subsets.save(new Subset(UuidV8.next(), parentId, caller.userId(), name, clock.instant()));
        List<SubsetItem> rows = new ArrayList<>(ids.size());
        for (int i = 0; i < ids.size(); i++) rows.add(new SubsetItem(UuidV8.next(), s.getId(), ids.get(i), i));
        items.saveAll(rows);
        return get(caller, s.getId());
    }

    @Transactional
    public SubsetDetailResponse get(Caller caller, UUID id) {
        Subset s = scopes.ownSubset(caller, id);
        SetAccessService.Access a = access.require(caller, s.getParentId(), SetRole.Need.VIEW);
        List<SubsetItem> rows = items.findBySubsetIdOrderByPositionAsc(id);
        Map<UUID, Question> byQuestion = questions.findAllById(rows.stream().map(SubsetItem::getQuestionId).toList())
                .stream().filter(q -> q.getSetId().equals(s.getParentId()))
                .collect(Collectors.toMap(Question::getId, Function.identity()));
        Map<UUID, QuestionProgress> mine = progress.findByUserIdAndSetId(caller.userId(), id).stream()
                .collect(Collectors.toMap(QuestionProgress::getQuestionId, Function.identity()));

        List<QuestionResponse> views = new ArrayList<>(rows.size());
        Map<UUID, UUID> sources = new LinkedHashMap<>();
        Map<UUID, ProgressResponse> prog = new LinkedHashMap<>();
        for (SubsetItem i : rows) {
            Question q = byQuestion.get(i.getQuestionId());
            if (q == null) continue;
            views.add(QuestionResponse.from(q).withId(i.getId()));
            sources.put(i.getId(), q.getId());
            QuestionProgress p = mine.get(i.getId());
            if (p != null) prog.put(i.getId(), ProgressResponse.from(p));
        }
        return new SubsetDetailResponse(s.getId(), s.getParentId(), a.set().getName(), a.set().getKind(), a.role(),
                s.getName(), s.getCreatedAt(), s.getUpdatedAt(), views, sources, prog,
                flags.findQuestionIds(caller.userId(), id));
    }

    /**
     * New name and question list. Questions kept keep their item (and its progress / flags); questions taken out lose
     * their progress and flags in the subset (finished rounds in the history stay).
     */
    @Transactional
    public SubsetDetailResponse update(Caller caller, UUID id, SubsetRequest req) {
        Subset s = scopes.ownSubset(caller, id);
        access.require(caller, s.getParentId(), SetRole.Need.VIEW);
        if (req == null) throw bad("The request body is empty.");
        String name = QuestionRules.setName(req.name());
        List<UUID> ids = questionIds(s.getParentId(), req.questionIds());

        Map<UUID, SubsetItem> existing = new HashMap<>();
        items.findBySubsetIdOrderByPositionAsc(id).forEach(i -> existing.put(i.getQuestionId(), i));
        List<SubsetItem> rows = new ArrayList<>(ids.size());
        for (int i = 0; i < ids.size(); i++) {
            SubsetItem item = existing.remove(ids.get(i));
            if (item == null) item = new SubsetItem(UuidV8.next(), id, ids.get(i), i);
            else item.setPosition(i);
            rows.add(item);
        }
        dropItems(existing.values());
        items.saveAll(rows);
        s.update(name, clock.instant());
        return get(caller, id);
    }

    @Transactional
    public void delete(Caller caller, UUID id) {
        deleteAll(List.of(scopes.ownSubset(caller, id)));
    }

    /* ---------------- kept in step with the parent ---------------- */

    /** The parent set is deleted: every subset of it goes too. */
    @Transactional
    public void parentDeleted(UUID parentId) {
        deleteAll(subsets.findByParentId(parentId));
    }

    /** Someone lost access to the parent (revoked / left): their subsets of it go. */
    @Transactional
    public void accessLost(UUID userId, UUID parentId) {
        deleteAll(subsets.findByParentIdAndOwnerIdOrderByCreatedAtAsc(parentId, userId));
    }

    /**
     * The parent was saved: questions whose answer key changed reset their progress in every subset (as in the parent);
     * deleted questions leave every subset.
     */
    @Transactional
    public void questionsChanged(Collection<UUID> answerChanged, Collection<UUID> removed) {
        Set<UUID> all = new HashSet<>(answerChanged);
        all.addAll(removed);
        if (all.isEmpty()) return;
        List<SubsetItem> hit = items.findByQuestionIdIn(all);
        if (hit.isEmpty()) return;
        Set<UUID> gone = new HashSet<>(removed);
        List<SubsetItem> drop = hit.stream().filter(i -> gone.contains(i.getQuestionId())).toList();
        List<UUID> reset = hit.stream().filter(i -> !gone.contains(i.getQuestionId())).map(SubsetItem::getId).toList();
        if (!reset.isEmpty()) progress.deleteByQuestionIdIn(reset);
        dropItems(drop);
    }

    private void dropItems(Collection<SubsetItem> drop) {
        if (drop.isEmpty()) return;
        List<UUID> ids = drop.stream().map(SubsetItem::getId).toList();
        progress.deleteByQuestionIdIn(ids);
        flags.deleteByQuestionIdIn(ids);
        items.deleteAllInBatch(drop);
    }

    private void deleteAll(List<Subset> list) {
        if (list.isEmpty()) return;
        List<UUID> ids = list.stream().map(Subset::getId).toList();
        for (UUID id : ids) {
            progress.deleteBySetId(id);
            flags.deleteBySetId(id);
            history.deleteBySetId(id);   // before rounds: the delete query relies on round ids
            rounds.deleteBySetId(id);
            testAnswers.deleteBySetId(id);   // before the tests: the delete query relies on their ids
            tests.deleteBySetId(id);
        }
        items.deleteBySubsetIdIn(ids);
        subsets.deleteAllInBatch(list);
    }

    /** Ids of the parent's questions, in order, without repeats; at least 1. */
    private List<UUID> questionIds(UUID parentId, List<UUID> raw) {
        if (raw == null || raw.isEmpty()) throw bad("Choose at least one question.");
        Set<UUID> ids = new LinkedHashSet<>();
        for (UUID id : raw) if (id != null) ids.add(id);
        if (ids.size() > limits.maxQuestionsPerSet()) {
            throw bad("A subset can have at most " + limits.maxQuestionsPerSet() + " questions.");
        }
        Set<UUID> inParent = questions.findAllById(ids).stream().filter(q -> q.getSetId().equals(parentId))
                .map(Question::getId).collect(Collectors.toSet());
        if (!inParent.containsAll(ids)) throw bad("Some questions are not in this set (it may have just changed). Reload and try again.");
        if (ids.isEmpty()) throw bad("Choose at least one question.");
        return List.copyOf(ids);
    }

    private static ApiException bad(String message) {
        return new ApiException(HttpStatus.BAD_REQUEST, message);
    }
}
