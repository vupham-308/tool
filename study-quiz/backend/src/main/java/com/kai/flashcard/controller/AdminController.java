package com.kai.flashcard.controller;

import java.util.UUID;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.response.AdminSetDetail;
import com.kai.flashcard.dto.response.AdminSetPage;
import com.kai.flashcard.dto.response.AdminStatsResponse;
import com.kai.flashcard.service.AdminSetService;
import com.kai.flashcard.service.AdminStatsService;

/**
 * Admin API (ADMIN only, enforced in SecurityConfig and at the gateway):
 * <pre>
 * GET /api/admin/stats        totals: sets, questions by type, people, shares / study activity
 * GET /api/admin/sets         every user's sets (?q= name / owner email, page, size), most recently edited first
 * GET /api/admin/sets/{id}    one set with its questions, READ-ONLY (no admin write endpoint: admins cannot edit
 *                             other people's sets; nobody's progress is returned)
 * </pre>
 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final AdminStatsService stats;
    private final AdminSetService sets;

    public AdminController(AdminStatsService stats, AdminSetService sets) {
        this.stats = stats;
        this.sets = sets;
    }

    @GetMapping("/sets")
    public AdminSetPage sets(@RequestParam(defaultValue = "") String q, @RequestParam(defaultValue = "0") int page,
                             @RequestParam(defaultValue = "50") int size) {
        return sets.list(q, page, size);
    }

    @GetMapping("/sets/{id}")
    public AdminSetDetail set(@PathVariable UUID id) {
        return sets.get(id);
    }

    @GetMapping("/stats")
    public AdminStatsResponse stats() {
        return stats.stats();
    }
}
