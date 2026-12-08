package com.kai.filetransfer.controller;

import java.net.URI;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.service.FileService;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Static files of other pages kept in the same R2 bucket under library/ (e.g. the Japanese listening lessons:
 * library/japanese/choukai/...). No sign-in. Redirects to a presigned R2 URL; the bucket itself stays private.
 *   GET /api/library/japanese/choukai/index.json -> 302 https://<account>.r2.cloudflarestorage.com/<bucket>/library/japanese/choukai/index.json?X-Amz-...
 */
@RestController
@RequestMapping("/api/library")
public class LibraryController {

    private static final String BASE = "/api/library/";

    private final FileService files;

    public LibraryController(FileService files) {
        this.files = files;
    }

    @GetMapping("/**")
    public ResponseEntity<Void> get(HttpServletRequest req) {
        String uri = req.getRequestURI();
        int at = uri.indexOf(BASE);
        String path = at < 0 ? "" : uri.substring(at + BASE.length());
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(files.libraryUrl(path)))
                // the presigned URL stays valid at least 1 hour (see FileService.libraryUrl)
                .header("Cache-Control", "public, max-age=600").build();
    }
}
