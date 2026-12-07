package com.kai.filetransfer.controller;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.service.StorageStatsService;

/**
 * Storage overview for the admin page (ADMIN only, enforced in SecurityConfig and at the gateway):
 * <pre>
 * GET /api/admin/storage[?refresh=true]
 *   { enabled, bucket, limitBytes,
 *     r2: { objects, bytes, pendingUploads, truncated, checkedAt, error? },   real bucket content, cached 10 min
 *     database: { files, bytes, byStatus },                                     what the app tracks
 *     topUsers: [{ id, email, files, bytes }],                                  10 biggest
 *     redis: { status: up|down|off, ms } }
 * </pre>
 */
@RestController
public class AdminStorageController {

    private final StorageStatsService stats;

    public AdminStorageController(StorageStatsService stats) {
        this.stats = stats;
    }

    @GetMapping("/api/admin/storage")
    public Map<String, Object> storage(@RequestParam(defaultValue = "false") boolean refresh) {
        return stats.stats(refresh);
    }
}
