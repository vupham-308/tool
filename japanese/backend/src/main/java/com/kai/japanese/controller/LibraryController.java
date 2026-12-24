package com.kai.japanese.controller;

import java.io.IOException;
import java.util.List;
import java.util.Map;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.service.LibraryService;
import com.kai.japanese.service.LessonEditor;
import com.kai.japanese.service.LessonEditor.Draft;
import com.fasterxml.jackson.databind.JsonNode;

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
    private final LessonEditor editor;

    public LibraryController(LibraryService library, LessonEditor editor) {
        this.library = library;
        this.editor = editor;
    }

    @PostMapping("/api/library/sign")
    public SignResponse sign(@RequestBody SignRequest req) {
        return new SignResponse(library.sign(req.paths()));
    }

    @GetMapping("/api/library/edit/{course}/{lesson}")
    public ResponseEntity<Draft> edit(@PathVariable String course, @PathVariable String lesson) throws IOException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(editor.load(course, lesson));
    }

    @PutMapping("/api/library/edit/{course}/{lesson}")
    public ResponseEntity<JsonNode> save(@PathVariable String course, @PathVariable String lesson,
            @RequestBody Draft draft) throws IOException {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(editor.save(course, lesson, draft));
    }
}
