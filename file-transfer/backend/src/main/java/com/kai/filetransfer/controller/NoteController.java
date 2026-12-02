package com.kai.filetransfer.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.dto.request.ExtendFileRequest;
import com.kai.filetransfer.dto.request.NoteRequest;
import com.kai.filetransfer.dto.response.NoteResponse;
import com.kai.filetransfer.service.NoteService;

/** "My file" text notes: VERIFIED_USER / ADMIN only (SecurityConfig), each account only its own notes (NoteService). */
@RestController
@RequestMapping("/api/notes")
public class NoteController {

    private final NoteService notes;

    public NoteController(NoteService notes) {
        this.notes = notes;
    }

    @GetMapping
    public List<NoteResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return notes.mine(owner(jwt)).stream().map(NoteResponse::of).toList();
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public NoteResponse create(@AuthenticationPrincipal Jwt jwt, @RequestBody NoteRequest body) {
        return NoteResponse.of(notes.create(owner(jwt), body.text(), body.retentionMinutes()));
    }

    @PatchMapping("/{id}")
    public NoteResponse extend(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody ExtendFileRequest body) {
        return NoteResponse.of(notes.extend(owner(jwt), id, body.retentionMinutes()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        notes.delete(owner(jwt), id);
    }

    private static UUID owner(Jwt jwt) {
        return UUID.fromString(jwt.getSubject());
    }
}
