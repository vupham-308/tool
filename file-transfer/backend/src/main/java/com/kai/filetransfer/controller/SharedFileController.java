package com.kai.filetransfer.controller;

import java.net.URI;
import java.time.Instant;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.dto.response.SharedFileResponse;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.service.FileService;

/** Share links: anyone with the link can download until it expires (no sign-in). */
@RestController
@RequestMapping("/api/files/s")
public class SharedFileController {

    private final FileService files;

    public SharedFileController(FileService files) {
        this.files = files;
    }

    @GetMapping("/{token}")
    public SharedFileResponse info(@PathVariable String token) {
        StoredFile f = files.shared(token);
        return new SharedFileResponse(f.getFileName(), f.getSizeBytes(), f.getContentType(), f.isPermanent() ? null : f.getExpiresAt(),
                f.getKind() == StoredFile.Kind.TEMP);
    }

    /** Redirects to a presigned R2 URL (10 minutes) that the browser shows (image, video, audio, PDF, text): previews. */
    @GetMapping("/{token}/view")
    public ResponseEntity<Void> view(@PathVariable String token) {
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(files.viewUrl(token)))
                .header("Cache-Control", "private, max-age=300").build();
    }

    /** Redirects to a presigned R2 URL (10 minutes): the browser downloads straight from R2 to disk. */
    @GetMapping("/{token}/download")
    public ResponseEntity<Void> download(@PathVariable String token) {
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(files.downloadUrl(token))).build();
    }
}
