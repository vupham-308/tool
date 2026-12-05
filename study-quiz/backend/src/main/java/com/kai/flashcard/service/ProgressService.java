package com.kai.flashcard.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.ProgressRequest;
import com.kai.flashcard.dto.response.ProgressResponse;
import com.kai.flashcard.dto.response.RoundDetailResponse;
import com.kai.flashcard.dto.response.RoundResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.ProgressHistory;
import com.kai.flashcard.model.ProgressRound;
import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionProgress;
import com.kai.flashcard.model.QuestionType;
import com.kai.flashcard.repository.ProgressHistoryRepository;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Progress: each (user, question) keeps the latest answer of the current round. Clients send many answers at once
 * (on leaving the tab, every ~30 seconds, or at 50 answers) so the server stays light. Resetting progress = closing
 * the current round into history (ProgressRound + ProgressHistory) and starting a new round.
 */
@Service
public class ProgressService {

    /** If the client's answeredAt is further than this in the future, the server time is used. */
    private static final Duration CLOCK_SKEW = Duration.ofMinutes(1);
    /** Most ids in one "delete from history" request. */
    private static final int MAX_DELETE = 500;

    private final QuestionProgressRepository progress;
    private final ProgressRoundRepository rounds;
    private final ProgressHistoryRepository history;
    private final AppProperties.Limits limits;
    private final Clock clock;

    public ProgressService(QuestionProgressRepository progress, ProgressRoundRepository rounds,
                           ProgressHistoryRepository history, AppProperties props, Clock clock) {
        this.progress = progress;
        this.rounds = rounds;
        this.history = history;
        this.limits = props.limits();
        this.clock = clock;
    }

    /**
     * Writes batched progress. Questions no longer in the set (deleted while pending) are skipped.
     * Same question: the entry with the newer answeredAt wins (also against the stored one).
     * CHOICE: the server re-grades against the current correct answer, it does not trust the client's isCorrect.
     * scope: a set or a subset (the caller's access was checked when it was built).
     */
    @Transactional
    public void save(Caller caller, StudyScope scope, List<ProgressRequest> entries) {
        UUID userId = caller.userId();
        UUID setId = scope.id();
        if (entries == null || entries.isEmpty()) return;
        if (entries.size() > limits.maxProgressBatch()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "At most " + limits.maxProgressBatch() + " questions per request.");
        }

        Instant now = clock.instant();
        Set<UUID> ids = new HashSet<>();
        for (ProgressRequest e : entries) {
            if (e == null || e.questionId() == null) throw new ApiException(HttpStatus.BAD_REQUEST, "questionId is required.");
            ids.add(e.questionId());
        }
        Map<UUID, Question> byId = scope.lookup().apply(ids);   // id in this scope -> the question it shows

        List<QuestionProgress.Key> keys = byId.keySet().stream().map(id -> new QuestionProgress.Key(userId, id)).toList();
        Map<UUID, QuestionProgress> current = new LinkedHashMap<>();
        progress.findAllById(keys).forEach(p -> current.put(p.getQuestionId(), p));

        List<ProgressRequest> ordered = new ArrayList<>(entries);
        ordered.sort(Comparator.comparing(e -> answeredAt(e, now)));

        Set<QuestionProgress> dirty = new HashSet<>();
        for (ProgressRequest e : ordered) {
            Question q = byId.get(e.questionId());
            if (q == null) continue;
            Instant at = answeredAt(e, now);
            QuestionProgress p = current.get(e.questionId());
            if (p != null && p.getAnsweredAt().isAfter(at)) continue;
            if (p == null) {
                p = new QuestionProgress(userId, e.questionId(), setId);
                current.put(e.questionId(), p);
            }
            if (q.getType() == QuestionType.CHOICE) {
                List<String> selected = QuestionRules.selection(e.selected(), limits.maxOptions());
                p.record(selected, QuestionRules.grade(q.getContent(), selected), at);
            } else {
                p.record(null, Boolean.TRUE.equals(e.isCorrect()), at);
            }
            dirty.add(p);
        }
        progress.saveAll(dirty);
    }

    /**
     * Resets the user's progress in the set (questions unchanged). Current progress is saved as one round
     * (progress_rounds + progress_history) before being deleted; no answers yet means no round is created.
     * Each set keeps at most maxRoundsPerSet latest rounds, older ones are deleted.
     * save = false: the progress is only deleted, nothing goes to history ("Làm lại, không lưu").
     */
    @Transactional
    public void reset(Caller caller, StudyScope scope) {
        reset(caller, scope, true);
    }

    @Transactional
    public void reset(Caller caller, StudyScope scope, boolean save) {
        UUID userId = caller.userId();
        UUID setId = scope.id();
        List<QuestionProgress> current = progress.findByUserIdAndSetId(userId, setId);
        if (current.isEmpty()) return;
        if (!save) {
            progress.deleteByUserIdAndSetId(userId, setId);
            return;
        }

        Integer last = rounds.maxRoundNo(userId, setId);
        Instant startedAt = current.stream().map(QuestionProgress::getAnsweredAt).min(Comparator.naturalOrder()).orElseThrow();
        int correct = (int) current.stream().filter(QuestionProgress::isCorrect).count();
        ProgressRound round = new ProgressRound(UuidV8.next(), userId, setId, last == null ? 1 : last + 1, startedAt,
                clock.instant(), scope.size(), current.size(), correct);
        rounds.save(round);
        history.saveAll(current.stream().map(p -> new ProgressHistory(round.getId(), p)).toList());
        progress.deleteByUserIdAndSetId(userId, setId);

        List<ProgressRound> all = rounds.findByUserIdAndSetIdOrderByRoundNoDesc(userId, setId);
        if (all.size() > limits.maxRoundsPerSet()) {
            List<ProgressRound> old = all.subList(limits.maxRoundsPerSet(), all.size());
            history.deleteByRoundIdIn(old.stream().map(ProgressRound::getId).toList());
            rounds.deleteAllInBatch(old);
        }
    }

    /**
     * "Thay tiến độ hiện tại bằng lượt này": the current progress is saved as a new round (if it has answers), then
     * the answers of the given round become the current progress. The old round stays in history.
     * Questions no longer in the scope are skipped; CHOICE answers are graded again against the current answer key.
     * Returns the new progress by id (same shape as GET /api/sets/{id}).
     */
    @Transactional
    public Map<UUID, ProgressResponse> restore(Caller caller, StudyScope scope, UUID roundId) {
        UUID userId = caller.userId();
        UUID setId = scope.id();
        rounds.findByIdAndUserIdAndSetId(roundId, userId, setId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Round not found."));
        List<ProgressHistory> old = history.findByRoundId(roundId);   // read before reset (which may trim old rounds)
        Map<UUID, Question> byId = scope.lookup().apply(old.stream().map(ProgressHistory::getQuestionId).toList());

        reset(caller, scope, true);

        List<QuestionProgress> fresh = new ArrayList<>();
        for (ProgressHistory h : old) {
            Question q = byId.get(h.getQuestionId());
            if (q == null) continue;
            QuestionProgress p = new QuestionProgress(userId, h.getQuestionId(), setId);
            if (q.getType() == QuestionType.CHOICE) {
                List<String> selected = h.getSelected() == null ? List.of() : List.copyOf(h.getSelected());
                p.record(selected, QuestionRules.grade(q.getContent(), selected), h.getAnsweredAt());
            } else {
                p.record(null, h.isCorrect(), h.getAnsweredAt());
            }
            fresh.add(p);
        }
        progress.saveAll(fresh);
        Map<UUID, ProgressResponse> out = new LinkedHashMap<>();
        fresh.forEach(p -> out.put(p.getQuestionId(), ProgressResponse.from(p)));
        return out;
    }

    /**
     * Deletes finished rounds (and their answers) from the history. Ids that are not the caller's rounds of this
     * scope are ignored. Round numbers of the others are kept. Returns how many were deleted.
     */
    @Transactional
    public int deleteRounds(Caller caller, StudyScope scope, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) return 0;
        if (ids.size() > MAX_DELETE) throw new ApiException(HttpStatus.BAD_REQUEST, "At most " + MAX_DELETE + " rounds per request.");
        List<ProgressRound> mine = rounds.findAllById(new HashSet<>(ids)).stream()
                .filter(r -> r.getUserId().equals(caller.userId()) && r.getSetId().equals(scope.id()))
                .toList();
        if (mine.isEmpty()) return 0;
        history.deleteByRoundIdIn(mine.stream().map(ProgressRound::getId).toList());
        rounds.deleteAllInBatch(mine);
        return mine.size();
    }

    /** The user's finished rounds in the set, newest first. */
    @Transactional
    public List<RoundResponse> rounds(Caller caller, StudyScope scope) {
        UUID userId = caller.userId();
        UUID setId = scope.id();
        return rounds.findByUserIdAndSetIdOrderByRoundNoDesc(userId, setId).stream().map(RoundResponse::from).toList();
    }

    /** One finished round: summary + final answer of each question. */
    @Transactional
    public RoundDetailResponse round(Caller caller, StudyScope scope, UUID roundId) {
        UUID userId = caller.userId();
        UUID setId = scope.id();
        ProgressRound round = rounds.findByIdAndUserIdAndSetId(roundId, userId, setId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Round not found."));
        Map<UUID, ProgressResponse> answers = new LinkedHashMap<>();
        history.findByRoundId(roundId).stream()
                .sorted(Comparator.comparing(ProgressHistory::getAnsweredAt))
                .forEach(h -> answers.put(h.getQuestionId(), ProgressResponse.from(h)));
        return new RoundDetailResponse(RoundResponse.from(round), answers);
    }

    private static Instant answeredAt(ProgressRequest e, Instant now) {
        Instant at = e.answeredAt();
        return at == null || at.isAfter(now.plus(CLOCK_SKEW)) ? now : at;
    }
}
