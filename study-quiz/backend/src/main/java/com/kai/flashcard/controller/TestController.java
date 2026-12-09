package com.kai.flashcard.controller;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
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

import com.kai.flashcard.dto.request.SaveTestRequest;
import com.kai.flashcard.dto.request.StartTestRequest;
import com.kai.flashcard.dto.response.TestDetailResponse;
import com.kai.flashcard.dto.response.TestResponse;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.Caller;
import com.kai.flashcard.service.StudyScope;
import com.kai.flashcard.service.StudyScopes;
import com.kai.flashcard.service.TestService;

/**
 * Tests ("Kiểm tra") of a set (/api/sets/{id}/tests) or of a subset (/api/subsets/{id}/tests), same endpoints.
 * Separate from the study progress: nothing here changes question_progress.
 *
 * POST   …/tests                      start a test (replaces the one in progress)          -> test + questions
 * GET    …/tests/current              the test in progress, to go on with it               -> 200 / 204 none
 * PATCH  …/tests/{t}                  save it: changed answers, question on screen, time   -> 204
 * POST   …/tests/{t}/submit           hand it in (graded on the server)                    -> test + questions
 * PUT    …/tests/{t}/answers/{pos}/accept   "Tính là đúng" for a typed answer, after handing in
 * DELETE …/tests/{t}                  cancel it / delete it from history                   -> 204
 * POST   …/tests/delete               delete handed-in tests from history, body [ids]     -> { deleted }
 * GET    …/tests                      handed-in tests, newest first
 * GET    …/tests/{t}                  one test with its questions and answers
 */
@RestController
@RequestMapping("/api/{kind:sets|subsets}/{id}/tests")
public class TestController {

    private final TestService tests;
    private final StudyScopes scopes;

    public TestController(TestService tests, StudyScopes scopes) {
        this.tests = tests;
        this.scopes = scopes;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public TestDetailResponse start(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                                    @RequestBody StartTestRequest req) {
        Caller c = caller(jwt);
        return tests.start(c, scope(c, kind, id), req);
    }

    @GetMapping("/current")
    public ResponseEntity<TestDetailResponse> current(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind,
                                                      @PathVariable UUID id) {
        Caller c = caller(jwt);
        return tests.current(c, scope(c, kind, id)).map(ResponseEntity::ok).orElseGet(() -> ResponseEntity.noContent().build());
    }

    @PatchMapping("/{testId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void save(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                     @PathVariable UUID testId, @RequestBody SaveTestRequest req) {
        Caller c = caller(jwt);
        tests.save(c, scope(c, kind, id), testId, req);
    }

    @PostMapping("/{testId}/submit")
    public TestDetailResponse submit(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                                     @PathVariable UUID testId, @RequestBody(required = false) SaveTestRequest req) {
        Caller c = caller(jwt);
        return tests.submit(c, scope(c, kind, id), testId, req);
    }

    @PutMapping("/{testId}/answers/{position}/accept")
    public TestDetailResponse accept(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                                     @PathVariable UUID testId, @PathVariable int position) {
        Caller c = caller(jwt);
        return tests.accept(c, scope(c, kind, id), testId, position);
    }

    @DeleteMapping("/{testId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                       @PathVariable UUID testId) {
        Caller c = caller(jwt);
        tests.delete(c, scope(c, kind, id), testId);
    }

    @PostMapping("/delete")
    public Map<String, Integer> deleteMany(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                                           @RequestBody List<UUID> ids) {
        Caller c = caller(jwt);
        return Map.of("deleted", tests.deleteMany(c, scope(c, kind, id), ids));
    }

    @GetMapping
    public List<TestResponse> history(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id) {
        Caller c = caller(jwt);
        return tests.history(c, scope(c, kind, id));
    }

    @GetMapping("/{testId}")
    public TestDetailResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable String kind, @PathVariable UUID id,
                                  @PathVariable UUID testId) {
        Caller c = caller(jwt);
        return tests.get(c, scope(c, kind, id), testId);
    }

    private StudyScope scope(Caller c, String kind, UUID id) {
        return kind.equals("subsets") ? scopes.forSubset(c, id) : scopes.forSet(c, id);
    }

    private static Caller caller(Jwt jwt) {
        try {
            return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"), jwt.getClaimAsString("role"));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
