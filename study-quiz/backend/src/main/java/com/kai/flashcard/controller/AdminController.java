package com.kai.flashcard.controller;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.dto.response.AdminStatsResponse;
import com.kai.flashcard.service.AdminStatsService;

/**
 * Admin API (ADMIN only, enforced in SecurityConfig and at the gateway):
 * <pre>
 * GET /api/admin/stats   totals: sets, questions by type, people, shares / study activity
 * </pre>
 */
@RestController
@RequestMapping("/api/admin")
public class AdminController {

    private final AdminStatsService stats;

    public AdminController(AdminStatsService stats) {
        this.stats = stats;
    }

    @GetMapping("/stats")
    public AdminStatsResponse stats() {
        return stats.stats();
    }
}
