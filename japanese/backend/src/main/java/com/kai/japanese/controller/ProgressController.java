package com.kai.japanese.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.exception.ApiException;
import com.kai.japanese.service.ProgressService;
import com.kai.japanese.service.ProgressService.AnswerView;
import com.kai.japanese.service.ProgressService.AttemptRequest;
import com.kai.japanese.service.ProgressService.AttemptView;
import com.kai.japanese.service.ProgressService.SaveRequest;

/**
 * The signed-in user's progress (only their own; nobody else can read it).
 *   GET  /api/progress/{course}                                  every saved exercise of the course
 *   PUT  /api/progress/{course}/{lesson}/{section}               save answers (+ score when checked); older saves are ignored
 *   POST /api/progress/{course}/{lesson}/{section}/attempts      one press of "Kiểm tra" -> history
 *   GET  /api/progress/{course}/{lesson}/{section}/attempts      history, newest first
 */
@RestController
@RequestMapping("/api/progress/{course}")
public class ProgressController {

    private final ProgressService progress;

    public ProgressController(ProgressService progress) {
        this.progress = progress;
    }

    @GetMapping
    public List<AnswerView> list(@AuthenticationPrincipal Jwt jwt, @PathVariable String course) {
        return progress.list(user(jwt), course);
    }

    @PutMapping("/{lesson}/{section}")
    public AnswerView save(@AuthenticationPrincipal Jwt jwt, @PathVariable String course, @PathVariable String lesson,
                           @PathVariable int section, @RequestBody SaveRequest req) {
        return progress.save(user(jwt), course, lesson, section, req);
    }

    @PostMapping("/{lesson}/{section}/attempts")
    @ResponseStatus(HttpStatus.CREATED)
    public AttemptView addAttempt(@AuthenticationPrincipal Jwt jwt, @PathVariable String course,
                                  @PathVariable String lesson, @PathVariable int section,
                                  @RequestBody AttemptRequest req) {
        return progress.addAttempt(user(jwt), course, lesson, section, req);
    }

    @GetMapping("/{lesson}/{section}/attempts")
    public List<AttemptView> attempts(@AuthenticationPrincipal Jwt jwt, @PathVariable String course,
                                      @PathVariable String lesson, @PathVariable int section) {
        return progress.attempts(user(jwt), course, lesson, section);
    }

    private static UUID user(Jwt jwt) {
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
