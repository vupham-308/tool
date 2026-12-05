package com.kai.flashcard.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.dto.request.SaveTestRequest;
import com.kai.flashcard.dto.request.StartTestRequest;
import com.kai.flashcard.dto.response.TestDetailResponse;
import com.kai.flashcard.dto.response.TestResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.Question;
import com.kai.flashcard.model.QuestionType;
import com.kai.flashcard.model.TestAnswer;
import com.kai.flashcard.model.TestAttempt;
import com.kai.flashcard.model.TestStatus;
import com.kai.flashcard.repository.TestAnswerRepository;
import com.kai.flashcard.repository.TestAttemptRepository;
import com.kai.flashcard.util.UuidV8;

/**
 * Tests ("Kiểm tra"), kept apart from the study progress: a test never touches question_progress / "Đã thuộc".
 * Flow: start (the browser sends the questions in the test's order) -> save (every few seconds: changed answers,
 * question on screen, time spent) -> submit (graded here, then history) or delete ("Hủy").
 * One test in progress per user and set / subset: starting a new one replaces it.
 */
@Service
public class TestService {

    static final Set<String> TYPES = Set.of("choice", "mc", "tf", "written");
    /** A test left in progress longer than this is dropped (when the user opens the set again). */
    static final Duration ABANDONED = Duration.ofDays(30);
    /** If the client's answeredAt is further than this in the future, the server time is used. */
    private static final Duration CLOCK_SKEW = Duration.ofMinutes(1);
    private static final int MAX_SETTINGS = 2000;

    /** Most ids in one "delete from history" request. */
    static final int MAX_DELETE = 500;

    private final TestAttemptRepository tests;
    private final TestAnswerRepository answers;
    private final AppProperties.Limits limits;
    private final Clock clock;

    public TestService(TestAttemptRepository tests, TestAnswerRepository answers, AppProperties props, Clock clock) {
        this.tests = tests;
        this.answers = answers;
        this.limits = props.limits();
        this.clock = clock;
    }

    @Transactional
    public TestDetailResponse start(Caller caller, StudyScope scope, StartTestRequest req) {
        if (req == null || req.questions() == null || req.questions().isEmpty()) throw bad("The test has no questions.");
        List<StartTestRequest.Item> items = req.questions();
        if (items.size() > limits.maxQuestionsPerSet()) throw bad("Too many questions.");
        if (req.settings() != null && req.settings().toString().length() > MAX_SETTINGS) throw bad("Settings too large.");

        Set<UUID> ids = new HashSet<>();
        for (StartTestRequest.Item it : items) {
            if (it == null || it.questionId() == null) throw bad("questionId is required.");
            ids.add(it.questionId());
        }
        Map<UUID, Question> byId = scope.lookup().apply(ids);
        for (StartTestRequest.Item it : items) {
            Question q = byId.get(it.questionId());
            if (q == null) throw bad("A question is not in this set.");
            if (!TYPES.contains(it.type())) throw bad("Invalid question type.");
            boolean choice = q.getType() == QuestionType.CHOICE;
            if (choice != it.type().equals("choice")) throw bad("Invalid question type for this question.");
            if (!choice && !"k2a".equals(it.dir()) && !"a2k".equals(it.dir())) throw bad("Invalid direction.");
            if (it.type().equals("tf") && it.truth() == null) throw bad("truth is required for true / false questions.");
        }

        dropInProgress(caller.userId(), scope.id());
        Instant now = clock.instant();
        TestAttempt t = tests.save(new TestAttempt(UuidV8.next(), caller.userId(), scope.id(), req.settings(), items.size(), now));
        List<TestAnswer> rows = new ArrayList<>();
        for (int i = 0; i < items.size(); i++) {
            StartTestRequest.Item it = items.get(i);
            boolean choice = it.type().equals("choice");
            rows.add(new TestAnswer(t.getId(), i, it.questionId(), it.type(), choice ? null : it.dir(),
                    it.type().equals("tf") ? it.truth() : null));
        }
        answers.saveAll(rows);
        return new TestDetailResponse(TestResponse.from(t), rows.stream().map(TestDetailResponse.Answer::from).toList());
    }

    /** The test in progress, to go on with it; empty if none (or left too long: then it is dropped). */
    @Transactional
    public Optional<TestDetailResponse> current(Caller caller, StudyScope scope) {
        List<TestAttempt> open = tests.findByUserIdAndSetIdAndStatus(caller.userId(), scope.id(), TestStatus.IN_PROGRESS);
        if (open.isEmpty()) return Optional.empty();
        TestAttempt t = open.stream().max((a, b) -> a.getUpdatedAt().compareTo(b.getUpdatedAt())).orElseThrow();
        if (t.getUpdatedAt().isBefore(clock.instant().minus(ABANDONED))) {
            dropInProgress(caller.userId(), scope.id());
            return Optional.empty();
        }
        return Optional.of(detail(t));
    }

    /** Saves a test in progress: changed answers (a newer answeredAt wins), question on screen, time spent. */
    @Transactional
    public void save(Caller caller, StudyScope scope, UUID testId, SaveTestRequest req) {
        TestAttempt t = own(caller, scope, testId);
        if (t.getStatus() != TestStatus.IN_PROGRESS) throw new ApiException(HttpStatus.CONFLICT, "The test was already handed in.");
        apply(t, answers.findByAttemptIdOrderByPositionAsc(t.getId()), req);
    }

    /**
     * Hands the test in: last answers saved, then graded. choice: against the question's current correct options;
     * mc: the card picked is the question's own card; tf: the answer matches truth; written: the browser's grading.
     * A blank answer is wrong. Only the handed-in tests of this set beyond maxTestsPerSet are deleted (oldest).
     */
    @Transactional
    public TestDetailResponse submit(Caller caller, StudyScope scope, UUID testId, SaveTestRequest req) {
        TestAttempt t = own(caller, scope, testId);
        if (t.getStatus() != TestStatus.IN_PROGRESS) throw new ApiException(HttpStatus.CONFLICT, "The test was already handed in.");
        List<TestAnswer> rows = answers.findByAttemptIdOrderByPositionAsc(t.getId());
        apply(t, rows, req);

        Map<Integer, Boolean> written = new HashMap<>();
        if (req != null && req.answers() != null) {
            for (SaveTestRequest.Answer a : req.answers()) {
                if (a != null && a.position() != null) written.put(a.position(), Boolean.TRUE.equals(a.correct()));
            }
        }
        Set<UUID> ids = new HashSet<>();
        rows.forEach(r -> ids.add(r.getQuestionId()));
        Map<UUID, Question> byId = scope.lookup().apply(ids);
        int right = 0;
        for (TestAnswer r : rows) {
            boolean ok = grade(r, byId.get(r.getQuestionId()), written.getOrDefault(r.getPosition(), false));
            r.setCorrect(ok);
            if (ok) right++;
        }
        answers.saveAll(rows);
        t.setCorrectCount(right);
        t.setCurrentIndex(0);
        t.setDurationMs(Math.min(t.getDurationMs(), Duration.between(t.getStartedAt(), clock.instant()).toMillis()));
        t.submit(clock.instant());
        tests.save(t);
        trim(caller.userId(), scope.id());
        return new TestDetailResponse(TestResponse.from(t), rows.stream().map(TestDetailResponse.Answer::from).toList());
    }

    /** "Tính là đúng": a typed answer graded wrong (not an exact match) counted as right, after handing in. */
    @Transactional
    public TestDetailResponse accept(Caller caller, StudyScope scope, UUID testId, int position) {
        TestAttempt t = own(caller, scope, testId);
        if (t.getStatus() != TestStatus.SUBMITTED) throw bad("The test is not handed in yet.");
        List<TestAnswer> rows = answers.findByAttemptIdOrderByPositionAsc(t.getId());
        TestAnswer r = rows.stream().filter(x -> x.getPosition() == position).findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Question not found."));
        if (!r.getType().equals("written") || r.getAnswer() == null) throw bad("Only a typed answer can be counted as right.");
        if (!Boolean.TRUE.equals(r.getCorrect())) {
            r.setCorrect(true);
            answers.save(r);
            t.setCorrectCount(t.getCorrectCount() + 1);
            tests.save(t);
        }
        return new TestDetailResponse(TestResponse.from(t), rows.stream().map(TestDetailResponse.Answer::from).toList());
    }

    /** "Hủy và tạo lại" (in progress) or deleting a test from history. */
    @Transactional
    public void delete(Caller caller, StudyScope scope, UUID testId) {
        TestAttempt t = own(caller, scope, testId);
        answers.deleteByAttemptIdIn(List.of(t.getId()));
        tests.delete(t);
    }

    /**
     * Deletes handed-in tests from the history ("Xoá" with a selection / "Chọn tất cả").
     * Ids that are not the caller's handed-in tests of this scope are ignored. Returns how many were deleted.
     */
    @Transactional
    public int deleteMany(Caller caller, StudyScope scope, List<UUID> ids) {
        if (ids == null || ids.isEmpty()) return 0;
        if (ids.size() > MAX_DELETE) throw bad("At most " + MAX_DELETE + " tests per request.");
        List<TestAttempt> mine = tests.findAllById(new HashSet<>(ids)).stream()
                .filter(t -> t.getUserId().equals(caller.userId()) && t.getSetId().equals(scope.id())
                        && t.getStatus() == TestStatus.SUBMITTED)
                .toList();
        if (mine.isEmpty()) return 0;
        answers.deleteByAttemptIdIn(mine.stream().map(TestAttempt::getId).toList());
        tests.deleteAllInBatch(mine);
        return mine.size();
    }

    /** Handed-in tests, newest first. */
    @Transactional
    public List<TestResponse> history(Caller caller, StudyScope scope) {
        return tests.findByUserIdAndSetIdAndStatusOrderBySubmittedAtDesc(caller.userId(), scope.id(), TestStatus.SUBMITTED)
                .stream().map(TestResponse::from).toList();
    }

    @Transactional
    public TestDetailResponse get(Caller caller, StudyScope scope, UUID testId) {
        return detail(own(caller, scope, testId));
    }

    // ---------- helpers ----------

    private void apply(TestAttempt t, List<TestAnswer> rows, SaveTestRequest req) {
        Instant now = clock.instant();
        if (req != null) {
            if (req.currentIndex() != null) t.setCurrentIndex(Math.max(0, Math.min(t.getTotalQuestions() - 1, req.currentIndex())));
            if (req.durationMs() != null) {
                long cap = Duration.between(t.getStartedAt(), now).toMillis();
                t.setDurationMs(Math.max(t.getDurationMs(), Math.max(0, Math.min(req.durationMs(), cap))));
            }
            if (req.answers() != null) {
                if (req.answers().size() > rows.size()) throw bad("Too many answers.");
                for (SaveTestRequest.Answer a : req.answers()) {
                    if (a == null || a.position() == null || a.position() < 0 || a.position() >= rows.size()) {
                        throw bad("Invalid question position.");
                    }
                    TestAnswer r = rows.get(a.position());
                    Instant at = a.answeredAt() == null || a.answeredAt().isAfter(now.plus(CLOCK_SKEW)) ? now : a.answeredAt();
                    if (r.getAnsweredAt() != null && r.getAnsweredAt().isAfter(at)) continue;   // a newer answer is stored
                    r.answer(normalize(r.getType(), a.answer()), at);
                }
                answers.saveAll(rows);
            }
        }
        t.setAnsweredCount((int) rows.stream().filter(r -> r.getAnswer() != null).count());
        t.touch(now);
        tests.save(t);
    }

    /** The answer in the form of its type, or null when blank. */
    private JsonNode normalize(String type, JsonNode a) {
        if (a == null || a.isNull()) return null;
        JsonNodeFactory f = JsonNodeFactory.instance;
        switch (type) {
            case "choice" -> {
                if (!a.isArray()) throw bad("A choice answer is a list of option ids.");
                List<String> ids = new ArrayList<>();
                a.forEach(x -> ids.add(x.isTextual() ? x.asText() : null));
                List<String> sel = QuestionRules.selection(ids, limits.maxOptions());
                if (sel.isEmpty()) return null;
                var arr = f.arrayNode();
                sel.forEach(arr::add);
                return arr;
            }
            case "mc" -> {
                if (!a.isTextual()) throw bad("A multiple-choice answer is a card id.");
                try {
                    return f.textNode(UUID.fromString(a.asText()).toString());
                } catch (IllegalArgumentException e) {
                    throw bad("A multiple-choice answer is a card id.");
                }
            }
            case "tf" -> {
                if (!a.isBoolean()) throw bad("A true / false answer is true or false.");
                return a;
            }
            default -> {
                if (!a.isTextual()) throw bad("A typed answer is text.");
                String s = a.asText().strip();
                if (s.length() > QuestionRules.MAX_ANSWER) throw bad("The answer is too long.");
                return s.isEmpty() ? null : f.textNode(s);
            }
        }
    }

    private static boolean grade(TestAnswer r, Question q, boolean writtenOk) {
        JsonNode a = r.getAnswer();
        if (a == null || q == null) return false;   // blank, or the question was deleted since
        return switch (r.getType()) {
            case "choice" -> {
                List<String> sel = new ArrayList<>();
                a.forEach(x -> sel.add(x.asText()));
                yield q.getType() == QuestionType.CHOICE && QuestionRules.grade(q.getContent(), sel);
            }
            case "mc" -> a.asText().equals(r.getQuestionId().toString());
            case "tf" -> r.getTruth() != null && a.asBoolean() == r.getTruth();
            default -> writtenOk;
        };
    }

    private TestDetailResponse detail(TestAttempt t) {
        return new TestDetailResponse(TestResponse.from(t),
                answers.findByAttemptIdOrderByPositionAsc(t.getId()).stream().map(TestDetailResponse.Answer::from).toList());
    }

    private TestAttempt own(Caller caller, StudyScope scope, UUID testId) {
        return tests.findByIdAndUserIdAndSetId(testId, caller.userId(), scope.id())
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Test not found."));
    }

    private void dropInProgress(UUID userId, UUID setId) {
        List<TestAttempt> open = tests.findByUserIdAndSetIdAndStatus(userId, setId, TestStatus.IN_PROGRESS);
        if (open.isEmpty()) return;
        answers.deleteByAttemptIdIn(open.stream().map(TestAttempt::getId).toList());
        tests.deleteAllInBatch(open);
    }

    private void trim(UUID userId, UUID setId) {
        List<TestAttempt> done = tests.findByUserIdAndSetIdAndStatusOrderBySubmittedAtDesc(userId, setId, TestStatus.SUBMITTED);
        if (done.size() <= limits.maxTestsPerSet()) return;
        List<TestAttempt> old = done.subList(limits.maxTestsPerSet(), done.size());
        answers.deleteByAttemptIdIn(old.stream().map(TestAttempt::getId).toList());
        tests.deleteAllInBatch(old);
    }

    private static ApiException bad(String msg) {
        return new ApiException(HttpStatus.BAD_REQUEST, msg);
    }
}
