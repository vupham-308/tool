package com.kai.japanese.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.databind.JsonNode;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.service.GradeService;
import com.kai.japanese.service.GradeService.Mark;
import com.kai.japanese.service.GradeService.Result;
import com.kai.japanese.service.ProgressService;

/**
 * Grading on the server (the answers never reach the browser before a check).
 *   POST /api/grade/{course}/{lesson}/{section}  {"picks": {"<item>": {"<field>": "b"}}, "record": true}
 *   -> {"ok": 7, "all": 9, "items": [null, [{"right": true, "answer": "b"}, null], …]}
 * record: true for a press of "Kiểm tra" (kept in the history); false to show the marks again (another device).
 */
@RestController
public class GradeController {

    public record GradeRequest(JsonNode picks, boolean record) {
    }

    public record WorkbookItemRequest(JsonNode picks) {
    }

    private final GradeService grades;
    private final ProgressService progress;

    public GradeController(GradeService grades, ProgressService progress) {
        this.grades = grades;
        this.progress = progress;
    }

    @PostMapping("/api/grade/{course}/{lesson}/{section}")
    public Result grade(@AuthenticationPrincipal Jwt jwt, @PathVariable String course, @PathVariable String lesson,
                        @PathVariable int section, @RequestBody GradeRequest req) {
        UUID user = userId(jwt);
        JsonNode picks = progress.checkedPicks(course, lesson, section, req.picks());
        Result r = grades.gradeOrFail(course, lesson, section, picks);
        if (req.record()) progress.addAttempt(user, course, lesson, section, picks, r.ok(), r.all());
        return r;
    }

    @PostMapping("/api/grade/bunkei/{lesson}/{section}/items/{label}")
    public List<Mark> gradeWorkbookItem(@AuthenticationPrincipal Jwt jwt, @PathVariable String lesson,
                                       @PathVariable int section, @PathVariable String label,
                                       @RequestBody WorkbookItemRequest req) {
        userId(jwt);
        JsonNode picks = progress.checkedPicks("bunkei", lesson, section, req.picks());
        return grades.gradeWorkbookItem(lesson, section, label, picks);
    }

    private static UUID userId(Jwt jwt) {
        try {
            return UUID.fromString(jwt.getSubject());
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
