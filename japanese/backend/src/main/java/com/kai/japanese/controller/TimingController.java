package com.kai.japanese.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.exception.ApiException;
import com.kai.japanese.service.TimingService;
import com.kai.japanese.service.TimingService.SaveRequest;
import com.kai.japanese.service.TimingService.TimingView;

/**
 * Script line times (the only copy: lesson.json has none; loaded by prepare.py's SQL, corrected by admins).
 *   GET /api/timing/{course}/{lesson}               every signed-in user: [{section, lines: {"3": [12.3, 15.8]}, at}]
 *   PUT /api/timing/{course}/{lesson}/{section}     ADMIN only (SecurityConfig): {"lines": {"0": [0, 4.2], …}}
 *                                                   replaces every line time of that exercise
 */
@RestController
@RequestMapping("/api/timing/{course}/{lesson}")
public class TimingController {

    private final TimingService timing;

    public TimingController(TimingService timing) {
        this.timing = timing;
    }

    @GetMapping
    public List<TimingView> list(@PathVariable String course, @PathVariable String lesson) {
        return timing.list(course, lesson);
    }

    @PutMapping("/{section}")
    public TimingView save(@AuthenticationPrincipal Jwt jwt, @PathVariable String course, @PathVariable String lesson,
                           @PathVariable int section, @RequestBody SaveRequest req) {
        UUID admin;
        try {
            admin = UUID.fromString(jwt.getSubject());
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
        return timing.save(admin, course, lesson, section, req);
    }
}
