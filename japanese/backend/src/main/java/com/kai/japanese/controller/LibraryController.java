package com.kai.japanese.controller;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.service.LibraryService;

/**
 * Presigned R2 links for lesson files (signed-in users only).
 *   POST /api/library/sign  {"paths": ["choukai/index.json", "choukai/26/A-01.mp3"]}
 *   -> {"urls": {"choukai/index.json": "https://...r2.cloudflarestorage.com/...?X-Amz-...", ...}}
 * A link stays valid at least 1 hour.
 */
@RestController
public class LibraryController {

    public record SignRequest(List<String> paths) {
    }

    public record SignResponse(Map<String, String> urls) {
    }

    private final LibraryService library;

    public LibraryController(LibraryService library) {
        this.library = library;
    }

    @PostMapping("/api/library/sign")
    public SignResponse sign(@RequestBody SignRequest req) {
        return new SignResponse(library.sign(req.paths()));
    }
}
