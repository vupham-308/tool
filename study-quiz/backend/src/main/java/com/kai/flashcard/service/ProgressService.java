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
import java.util.function.Function;
import java.util.stream.Collectors;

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
import com.kai.flashcard.model.QuestionSet;
import com.kai.flashcard.model.QuestionType;
import com.kai.flashcard.model.SetRole;
import com.kai.flashcard.repository.ProgressHistoryRepository;
import com.kai.flashcard.repository.ProgressRoundRepository;
import com.kai.flashcard.repository.QuestionProgressRepository;
import com.kai.flashcard.repository.QuestionRepository;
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

    private final SetAccessService access;
    private final QuestionRepository questions;
    private final QuestionProgressRepository progress;
    private final ProgressRoundRepository rounds;
    private final ProgressHistoryRepository history;
    private final AppProperties.Limits limits;
    private final Clock clock;

    public ProgressService(SetAccessService access, QuestionRepository questions, QuestionProgressRepository progress,
                           ProgressRoundRepository rounds, ProgressHistoryRepository history,
                           AppProperties props, Clock clock) {
        this.access = access;
        this.questions = questions;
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
     */
    @Transactional
    public void save(Caller caller, UUID setId, List<ProgressRequest> entries) {
        UUID userId = caller.userId();
        if (entries == null || entries.isEmpty()) return;
        if (entries.size() > limits.maxProgressBatch()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "At most " + limits.maxProgressBatch() + " questions per request.");
        }
        access.require(caller, setId, SetRole.Need.VIEW);

        Instant now = clock.instant();
        Set<UUID> ids = new HashSet<>();
        for (ProgressRequest e : entries) {
            if (e == null || e.questionId() == null) throw new ApiException(HttpStatus.BAD_REQUEST, "questionId is required.");
            ids.add(e.questionId());
        }
        Map<UUID, Question> byId = questions.findAllById(ids).stream()
                .filter(q -> q.getSetId().equals(setId))
                .collect(Collectors.toMap(Question::getId, Function.identity()));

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
            QuestionProgress p = current.get(q.getId());
            if (p != null && p.getAnsweredAt().isAfter(at)) continue;
            if (p == null) {
                p = new QuestionProgress(userId, q.getId(), setId);
                current.put(q.getId(), p);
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
     */
    @Transactional
    public void reset(Caller caller, UUID setId) {
        UUID userId = caller.userId();
        QuestionSet set = access.require(caller, setId, SetRole.Need.VIEW).set();
        List<QuestionProgress> current = progress.findByUserIdAndSetId(userId, setId);
        if (current.isEmpty()) return;

        Integer last = rounds.maxRoundNo(userId, setId);
        Instant startedAt = current.stream().map(QuestionProgress::getAnsweredAt).min(Comparator.naturalOrder()).orElseThrow();
        int correct = (int) current.stream().filter(QuestionProgress::isCorrect).count();
        ProgressRound round = new ProgressRound(UuidV8.next(), userId, setId, last == null ? 1 : last + 1, startedAt,
                clock.instant(), set.getQuestionCount(), current.size(), correct);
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

    /** The user's finished rounds in the set, newest first. */
    @Transactional
    public List<RoundResponse> rounds(Caller caller, UUID setId) {
        UUID userId = caller.userId();
        access.require(caller, setId, SetRole.Need.VIEW);
        return rounds.findByUserIdAndSetIdOrderByRoundNoDesc(userId, setId).stream().map(RoundResponse::from).toList();
    }

    /** One finished round: summary + final answer of each question. */
    @Transactional
    public RoundDetailResponse round(Caller caller, UUID setId, UUID roundId) {
        UUID userId = caller.userId();
        access.require(caller, setId, SetRole.Need.VIEW);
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
