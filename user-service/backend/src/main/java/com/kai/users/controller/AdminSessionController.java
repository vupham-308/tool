package com.kai.users.controller;

import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.users.dto.response.PageResponse;
import com.kai.users.dto.response.SessionResponse;
import com.kai.users.model.UserSession;
import com.kai.users.service.SessionService;

/** ADMIN: every active session in the whole system (enforced in SecurityConfig). */
@RestController
@RequestMapping("/api/admin/sessions")
public class AdminSessionController {

    private static final int MAX_PAGE_SIZE = 10;

    private final SessionService sessions;

    public AdminSessionController(SessionService sessions) {
        this.sessions = sessions;
    }

    /** Most recently used first. */
    @GetMapping
    public PageResponse<SessionResponse> list(@AuthenticationPrincipal Jwt jwt,
                                                 @RequestParam(defaultValue = "0") int page,
                                                 @RequestParam(defaultValue = "50") int size) {
        int p = Math.max(0, page);
        int s = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        UUID current = MeController.sessionId(jwt);
        Page<UserSession> result = sessions.allActive(PageRequest.of(p, s, Sort.by(Sort.Direction.DESC, "lastUsedAt")));
        return new PageResponse<>(result.map(x -> SessionResponse.of(x, current, true)).getContent(),
                result.getTotalElements(), p, s);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revoke(@PathVariable UUID id) {
        sessions.revoke(id, null, "admin");
    }
}
