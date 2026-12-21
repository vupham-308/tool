package com.kai.filetransfer.controller;

import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import com.kai.filetransfer.dto.request.PersonalNoteRequest;
import com.kai.filetransfer.dto.response.PersonalNoteResponse;
import com.kai.filetransfer.service.PersonalNoteService;

/** My Note: verified accounts, permanent storage, owner-scoped access. */
@RestController
@RequestMapping("/api/my-notes")
public class PersonalNoteController {
    private final PersonalNoteService notes;
    public PersonalNoteController(PersonalNoteService notes) { this.notes = notes; }

    @GetMapping
    public List<PersonalNoteResponse.Summary> list(@AuthenticationPrincipal Jwt jwt) {
        return notes.mine(owner(jwt)).stream().map(PersonalNoteResponse.Summary::of).toList();
    }
    @GetMapping("/{id}")
    public PersonalNoteResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        return PersonalNoteResponse.of(notes.get(owner(jwt), id));
    }
    @PutMapping("/{id}")
    public PersonalNoteResponse save(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody PersonalNoteRequest body) {
        return PersonalNoteResponse.of(notes.save(owner(jwt), id, body.title(), body.content(), body.version()));
    }
    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestParam Long version) {
        notes.delete(owner(jwt), id, version);
    }
    private static UUID owner(Jwt jwt) { return UUID.fromString(jwt.getSubject()); }
}
