package com.kai.users.controller;

import java.util.List;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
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
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import jakarta.validation.Valid;

import com.kai.users.dto.request.CreateUserRequest;
import com.kai.users.dto.request.ResetPasswordRequest;
import com.kai.users.dto.request.UpdateUserRequest;
import com.kai.users.dto.response.PageResponse;
import com.kai.users.dto.response.SessionResponse;
import com.kai.users.dto.response.CreatedUserResponse;
import com.kai.users.dto.response.UserResponse;
import com.kai.users.model.Role;
import com.kai.users.model.User;
import com.kai.users.service.MailNotifier;
import com.kai.users.service.SessionService;
import com.kai.users.service.UserService;

/** User management: ADMIN only (enforced in SecurityConfig). */
@RestController
@RequestMapping("/api/admin/users")
public class AdminUserController {

    private static final int MAX_PAGE_SIZE = 100;

    private final UserService users;
    private final SessionService sessions;
    private final MailNotifier mail;

    public AdminUserController(UserService users, SessionService sessions, MailNotifier mail) {
        this.users = users;
        this.sessions = sessions;
        this.mail = mail;
    }

    /** Search by email / name (q), filter by role, newest first. */
    @GetMapping
    public PageResponse<UserResponse> list(@RequestParam(required = false) String q,
                                              @RequestParam(required = false) Role role,
                                              @RequestParam(defaultValue = "0") int page,
                                              @RequestParam(defaultValue = "20") int size) {
        int p = Math.max(0, page);
        int s = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        Page<User> result = users.search(q, role, PageRequest.of(p, s, Sort.by(Sort.Direction.DESC, "createdAt")));
        return new PageResponse<>(result.map(UserResponse::from).getContent(), result.getTotalElements(), p, s);
    }

    @GetMapping("/{id}")
    public UserResponse get(@PathVariable UUID id) {
        return UserResponse.from(users.get(id));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public CreatedUserResponse create(@Valid @RequestBody CreateUserRequest body) {
        User u = users.create(body.email(), body.password(), body.displayName(), body.role());
        // Saved first (the transaction is over), then the welcome e-mail with the initial password, in the background
        MailNotifier.Result sent = Boolean.FALSE.equals(body.sendEmail()) ? MailNotifier.Result.SKIPPED : mail.welcome(u, body.password());
        return new CreatedUserResponse(UserResponse.from(u), sent.name());
    }

    /** Rename / change role / lock-unlock. Locking signs the user out of every session. */
    @PatchMapping("/{id}")
    public UserResponse update(@PathVariable UUID id, @RequestBody UpdateUserRequest body) {
        return UserResponse.from(users.adminUpdate(id, body.displayName(), body.role(), body.enabled()));
    }

    @PostMapping("/{id}/password")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void resetPassword(@PathVariable UUID id, @Valid @RequestBody ResetPasswordRequest body) {
        users.adminResetPassword(id, body.newPassword());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        users.delete(MeController.userId(jwt), id);
    }

    /** Active sessions of one user. */
    @GetMapping("/{id}/sessions")
    public List<SessionResponse> userSessions(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        users.get(id);
        UUID current = MeController.sessionId(jwt);
        return sessions.activeOf(id).stream().map(s -> SessionResponse.of(s, current, false)).toList();
    }

    /** Signs the user out of every device. */
    @DeleteMapping("/{id}/sessions")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void revokeUserSessions(@PathVariable UUID id) {
        users.get(id);
        sessions.revokeAll(id, "admin");
    }
}
