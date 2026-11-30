package com.kai.flashcard.service;

import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.CreateSetRequest;
import com.kai.flashcard.dto.request.QuestionRequest;
import com.kai.flashcard.dto.request.UpdateSetRequest;
import com.kai.flashcard.dto.response.ProgressResponse;
import com.kai.flashcard.dto.response.QuestionResponse;
import com.kai.flashcard.dto.response.SetDetailResponse;
import com.kai.flashcard.dto.response.SetSummaryResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionProgress;
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.SetKind;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.model.SetShare;
import com.kai.flashcard.repository.CorrectCount;
import com.kai.flashcard.repository.ProgressHistoryRepository;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.repository.QuestionRepository;
import com.kai.flashcard.repository.QuestionSetRepository;
import com.kai.flashcard.repository.SetShareRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Create / read / edit / delete question sets. Access is checked in SetAccessService: view = owner or shared,
 * edit = owner or EDIT permission, delete = owner only. No access at all to the set = 404.
 */
@Service
public class SetService {

    private final QuestionSetRepository sets;
    private final QuestionRepository questions;
    private final QuestionProgressRepository progress;
    private final ProgressRoundRepository rounds;
    private final ProgressHistoryRepository history;
    private final SetShareRepository shares;
    private final SetAccessService access;
    private final AppProperties.Limits limits;
    private final Clock clock;

    public SetService(QuestionSetRepository sets, QuestionRepository questions, QuestionProgressRepository progress,
                      ProgressRoundRepository rounds, ProgressHistoryRepository history, SetShareRepository shares,
                      SetAccessService access, AppProperties props, Clock clock) {
        this.sets = sets;
        this.questions = questions;
        this.progress = progress;
        this.rounds = rounds;
        this.history = history;
        this.shares = shares;
        this.access = access;
        this.limits = props.limits();
        this.clock = clock;
    }

    /** Own sets + sets shared with me, most recently edited first. First sight of a shared set binds the account to the share. */
    @Transactional
    public List<SetSummaryResponse> list(Caller caller) {
        Map<UUID, Long> correct = progress.countCorrectBySet(caller.userId()).stream()
                .collect(Collectors.toMap(CorrectCount::setId, CorrectCount::count));

        Map<UUID, SetRole> roles = new HashMap<>();
        List<QuestionSet> all = new ArrayList<>(sets.findByOwnerIdOrderByUpdatedAtDesc(caller.userId()));
        all.forEach(s -> roles.put(s.getId(), SetRole.OWNER));
        if (caller.email() != null) {
            List<SetShare> mine = shares.findForGrantee(caller.email(), caller.userId());
            for (SetShare sh : mine) {
                if (sh.getGranteeUserId() == null) sh.bind(caller.userId());
                roles.putIfAbsent(sh.getSetId(), SetRole.of(sh.getPermission()));
            }
            sets.findAllById(mine.stream().map(SetShare::getSetId).toList()).stream()
                    .filter(s -> !s.getOwnerId().equals(caller.userId()))
                    .forEach(all::add);
        }
        all.sort(Comparator.comparing(QuestionSet::getUpdatedAt).reversed());
        return all.stream()
                .map(s -> new SetSummaryResponse(s.getId(), s.getName(), s.getKind(), roles.get(s.getId()), s.getOwnerEmail(),
                        s.getQuestionCount(), correct.getOrDefault(s.getId(), 0L), s.getVersion(), s.getCreatedAt(),
                        s.getUpdatedAt()))
                .toList();
    }

    @Transactional
    public SetDetailResponse create(Caller caller, CreateSetRequest req) {
        if (req == null) throw new ApiException(HttpStatus.BAD_REQUEST, "The request body is empty.");
        String name = QuestionRules.setName(req.name());
        List<QuestionRules.Normalized> items = normalizeAll(req.questions());
        if (sets.countByOwnerId(caller.userId()) >= limits.maxSetsPerUser()) {
            throw new ApiException(HttpStatus.CONFLICT, "You have reached the limit of " + limits.maxSetsPerUser() + " sets. Delete some old sets and try again.");
        }

        Instant now = clock.instant();
        QuestionSet set = new QuestionSet(UuidV8.next(), caller.userId(), caller.email(), name, SetKind.of(req.kind()), now);
        set.setQuestionCount(items.size());
        sets.saveAndFlush(set);

        List<Question> rows = new ArrayList<>(items.size());
        for (int i = 0; i < items.size(); i++) {
            Question q = new Question(UuidV8.next(), set.getId(), now);
            apply(q, items.get(i), i);
            rows.add(q);
        }
        questions.saveAll(rows);
        return detail(set, SetRole.OWNER, rows, Map.of());
    }

    @Transactional
    public SetDetailResponse get(Caller caller, UUID setId) {
        SetAccessService.Access a = access.require(caller, setId, SetRole.Need.VIEW);
        return detail(a.set(), a.role(), questions.findBySetIdOrderByPositionAsc(setId), mine(caller, setId));
    }

    /**
     * Replaces the whole set (owner or EDIT): a question with an existing id = edit (keeps the id, keeps progress unless the
     * correct answer changes), no id = new question, existing questions not sent = deleted (with everyone's progress).
     */
    @Transactional
    public SetDetailResponse update(Caller caller, UUID setId, UpdateSetRequest req) {
        if (req == null) throw new ApiException(HttpStatus.BAD_REQUEST, "The request body is empty.");
        SetAccessService.Access a = access.require(caller, setId, SetRole.Need.EDIT);
        QuestionSet set = a.set();
        if (req.version() == null) throw new ApiException(HttpStatus.BAD_REQUEST, "The set version is required.");
        if (req.version() != set.getVersion()) throw conflict();

        String name = QuestionRules.setName(req.name());
        List<QuestionRequest> inputs = req.questions() == null ? List.of() : req.questions();
        List<QuestionRules.Normalized> items = normalizeAll(inputs);

        Instant now = clock.instant();
        Map<UUID, Question> existing = new LinkedHashMap<>();
        questions.findBySetIdOrderByPositionAsc(setId).forEach(q -> existing.put(q.getId(), q));

        Set<UUID> seen = new HashSet<>();
        Set<UUID> resetProgress = new HashSet<>();
        List<Question> rows = new ArrayList<>(items.size());
        for (int i = 0; i < items.size(); i++) {
            UUID id = inputs.get(i).id();
            if (id != null && !seen.add(id)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Question " + (i + 1) + ": has the same id as another question.");
            }
            QuestionRules.Normalized n = items.get(i);
            Question q = id == null ? null : existing.remove(id);
            if (q == null) {
                // New question (or an id of a deleted question): assign a new id
                q = new Question(UuidV8.next(), setId, now);
            } else {
                boolean changed = q.getType() != n.type() || !Objects.equals(q.getPrompt(), n.prompt())
                        || !Objects.equals(q.getContent(), n.content());
                if (QuestionRules.answerKeyChanged(q.getType(), q.getContent(), n.type(), n.content())) {
                    resetProgress.add(q.getId());
                }
                if (changed) q.setUpdatedAt(now);
            }
            apply(q, n, i);
            rows.add(q);
        }

        Collection<Question> removed = existing.values();
        removed.forEach(q -> resetProgress.add(q.getId()));
        if (!resetProgress.isEmpty()) progress.deleteByQuestionIdIn(resetProgress);
        if (!removed.isEmpty()) questions.deleteAllInBatch(removed);
        questions.saveAll(rows);

        set.setName(name);
        set.setQuestionCount(rows.size());
        set.setUpdatedAt(now);
        sets.saveAndFlush(set); // bumps version; edited at the same time by another tab / device / person -> 409

        return detail(set, a.role(), rows, mine(caller, setId));
    }

    /** Owner only. Deletes the questions, shares, progress and history of everyone. */
    @Transactional
    public void delete(Caller caller, UUID setId) {
        QuestionSet set = access.require(caller, setId, SetRole.Need.OWNER).set();
        progress.deleteBySetId(setId);
        history.deleteBySetId(setId);   // before rounds: the delete query relies on round ids
        rounds.deleteBySetId(setId);
        shares.deleteBySetId(setId);
        questions.deleteBySetId(setId);
        sets.delete(set);
    }

    static ApiException conflict() {
        return new ApiException(HttpStatus.CONFLICT, "This set was just changed in another tab or device. Reload and try again.");
    }

    private Map<UUID, QuestionProgress> mine(Caller caller, UUID setId) {
        return progress.findByUserIdAndSetId(caller.userId(), setId).stream()
                .collect(Collectors.toMap(QuestionProgress::getQuestionId, Function.identity()));
    }

    private List<QuestionRules.Normalized> normalizeAll(List<QuestionRequest> inputs) {
        List<QuestionRequest> list = inputs == null ? List.of() : inputs;
        if (list.size() > limits.maxQuestionsPerSet()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "A set can have at most " + limits.maxQuestionsPerSet() + " questions.");
        }
        List<QuestionRules.Normalized> out = new ArrayList<>(list.size());
        for (int i = 0; i < list.size(); i++) out.add(QuestionRules.normalize(list.get(i), i, limits.maxOptions()));
        return out;
    }

    private static void apply(Question q, QuestionRules.Normalized n, int position) {
        q.setType(n.type());
        q.setPrompt(n.prompt());
        q.setContent(n.content());
        q.setPosition(position);
    }

    private static SetDetailResponse detail(QuestionSet set, SetRole role, List<Question> rows,
                                            Map<UUID, QuestionProgress> mine) {
        Map<UUID, ProgressResponse> prog = new LinkedHashMap<>();
        List<QuestionResponse> views = new ArrayList<>(rows.size());
        for (Question q : rows) {
            views.add(QuestionResponse.from(q));
            QuestionProgress p = mine.get(q.getId());
            if (p != null) prog.put(q.getId(), ProgressResponse.from(p));
        }
        return new SetDetailResponse(set.getId(), set.getName(), set.getKind(), role, set.getOwnerEmail(), set.getVersion(),
                set.getCreatedAt(), set.getUpdatedAt(), views, prog);
    }
}
