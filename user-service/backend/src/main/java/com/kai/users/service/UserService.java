package com.kai.users.service;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.users.exception.ApiException;
import com.kai.users.model.Role;
import com.kai.users.model.User;
import com.kai.users.repository.UserRepository;

/**
 * Every operation on the users table and the business rules (passwords, emails, there is always an ADMIN).
 * No self sign-up: users are created by ADMIN (POST /api/admin/users) or the first ADMIN from environment variables.
 */
@Service
@Transactional
public class UserService {

    public static final int MIN_PASSWORD = 8;
    /** BCrypt only uses the first 72 bytes. */
    public static final int MAX_PASSWORD_BYTES = 72;
    public static final int MAX_NAME = 100;

    private final UserRepository repo;
    private final PasswordEncoder encoder;
    private final SessionService sessions;
    /** Compared against a dummy hash when the email does not exist: same response time, emails cannot be probed. */
    private final String dummyHash;

    public UserService(UserRepository repo, PasswordEncoder encoder, SessionService sessions) {
        this.repo = repo;
        this.encoder = encoder;
        this.sessions = sessions;
        this.dummyHash = encoder.encode("dummy-password-for-timing");
    }

    public static String normalizeEmail(String email) {
        return email == null ? "" : email.strip().toLowerCase(Locale.ROOT);
    }

    // ---------- create / sign in ----------

    public User create(String email, String password, String displayName, Role role) {
        String e = normalizeEmail(email);
        checkPassword(password);
        String name = cleanName(displayName);
        if (repo.existsByEmail(e)) throw new ApiException(HttpStatus.CONFLICT, "This email is already in use.");
        return repo.save(new User(e, name, encoder.encode(password), role == null ? Role.USER : role));
    }

    public User authenticate(String email, String password) {
        Optional<User> found = repo.findByEmail(normalizeEmail(email));
        boolean ok = encoder.matches(password == null ? "" : password,
                found.map(User::getPasswordHash).orElse(dummyHash));
        if (found.isEmpty() || !ok) throw new ApiException(HttpStatus.UNAUTHORIZED, "Incorrect email or password.");
        User u = found.get();
        if (!u.isEnabled()) throw new ApiException(HttpStatus.FORBIDDEN, "This account is disabled. Contact an administrator.");
        u.setLastLoginAt(Instant.now());
        return u;
    }

    // ---------- self-service ----------

    @Transactional(readOnly = true)
    public User get(UUID id) {
        return repo.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "User not found."));
    }

    public User updateProfile(UUID id, String displayName) {
        User u = get(id);
        u.setDisplayName(cleanName(displayName));
        return u;
    }

    /**
     * Change password: signs out every other device, keeps the current session (currentSession).
     * Old access tokens (this session's included) stop working: the client calls /api/auth/refresh for a new token.
     */
    public void changeOwnPassword(UUID id, UUID currentSession, String currentPassword, String newPassword) {
        User u = checkOwnPasswordChange(id, currentPassword, newPassword);
        applyOwnPasswordHash(u.getId(), currentSession, encoder.encode(newPassword));
    }

    /** Step 1 of a password change: the current password is right and the new one is valid. Returns the user. */
    @Transactional(readOnly = true)
    public User checkOwnPasswordChange(UUID id, String currentPassword, String newPassword) {
        User u = get(id);
        if (currentPassword == null || !encoder.matches(currentPassword, u.getPasswordHash())) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Current password is incorrect.");
        }
        checkPassword(newPassword);
        if (currentPassword.equals(newPassword)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "The new password must be different from the current one.");
        }
        return u;
    }

    /** BCrypt hash of a new password (kept until the e-mailed code is confirmed). */
    public String hashPassword(String password) {
        return encoder.encode(password);
    }

    /** Last step: sets the new password hash, other devices are signed out, this session stays. */
    @Transactional
    public void applyOwnPasswordHash(UUID id, UUID currentSession, String passwordHash) {
        User u = get(id);
        u.setPasswordHash(passwordHash);
        u.revokeTokens();
        sessions.revokeAllExcept(id, currentSession, "password");
    }

    // ---------- ADMIN ----------

    @Transactional(readOnly = true)
    public Page<User> search(String q, Role role, Pageable pageable) {
        Specification<User> spec = (root, query, cb) -> cb.conjunction();
        if (role != null) {
            spec = spec.and((root, query, cb) -> cb.equal(root.get("role"), role));
        }
        if (q != null && !q.isBlank()) {
            String like = "%" + escapeLike(q.strip().toLowerCase(Locale.ROOT)) + "%";
            spec = spec.and((root, query, cb) -> cb.or(
                    cb.like(root.<String>get("email"), like, '\\'),
                    cb.like(cb.lower(root.<String>get("displayName")), like, '\\')));
        }
        return repo.findAll(spec, pageable);
    }

    /**
     * Updates name / role / status. Role change: old access tokens are rejected here, a refresh gets the new role.
     * Lock: signs out every session.
     */
    public User adminUpdate(UUID id, String displayName, Role role, Boolean enabled) {
        User u = get(id);
        boolean losesAdmin = u.getRole() == Role.ADMIN && u.isEnabled()
                && ((role != null && role != Role.ADMIN) || Boolean.FALSE.equals(enabled));
        if (losesAdmin) ensureAnotherActiveAdmin();

        if (displayName != null) u.setDisplayName(cleanName(displayName));
        boolean revoke = false;
        if (role != null && role != u.getRole()) {
            u.setRole(role);
            revoke = true;
        }
        boolean disabled = false;
        if (enabled != null && enabled != u.isEnabled()) {
            u.setEnabled(enabled);
            revoke = true;
            disabled = !enabled;
        }
        if (revoke) u.revokeTokens();
        // Kept last: the bulk update query runs only after all changes to u are flushed
        if (disabled) sessions.revokeAll(id, "disabled");
        return u;
    }

    public void adminResetPassword(UUID id, String newPassword) {
        User u = get(id);
        checkPassword(newPassword);
        u.setPasswordHash(encoder.encode(newPassword));
        u.revokeTokens();
        sessions.revokeAll(id, "password");
    }

    public void delete(UUID actorId, UUID id) {
        User u = get(id);
        if (u.getId().equals(actorId)) {
            throw new ApiException(HttpStatus.CONFLICT, "You cannot delete the account you are signed in with.");
        }
        if (u.getRole() == Role.ADMIN && u.isEnabled()) ensureAnotherActiveAdmin();
        repo.delete(u);
    }

    // ---------- bootstrap ----------

    @Transactional(readOnly = true)
    public boolean hasAdmin() {
        return repo.existsByRole(Role.ADMIN);
    }

    @Transactional(readOnly = true)
    public Optional<User> findByEmail(String email) {
        return repo.findByEmail(normalizeEmail(email));
    }

    public void promoteToAdmin(UUID id) {
        User u = get(id);
        u.setRole(Role.ADMIN);
        u.setEnabled(true);
        u.revokeTokens();
    }

    // ---------- checks ----------

    private void ensureAnotherActiveAdmin() {
        if (repo.countByRoleAndEnabledTrue(Role.ADMIN) <= 1) {
            throw new ApiException(HttpStatus.CONFLICT, "The system must keep at least one active ADMIN.");
        }
    }

    static void checkPassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Password must be at least " + MIN_PASSWORD + " characters.");
        }
        if (password.getBytes(StandardCharsets.UTF_8).length > MAX_PASSWORD_BYTES) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Password is too long (max 72 bytes, about 72 ASCII characters).");
        }
    }

    static String cleanName(String name) {
        String s = name == null ? "" : name.replaceAll("\\p{Cntrl}", "").strip();
        if (s.isEmpty()) throw new ApiException(HttpStatus.BAD_REQUEST, "Display name must not be empty.");
        if (s.length() > MAX_NAME) throw new ApiException(HttpStatus.BAD_REQUEST, "Display name must be at most 100 characters.");
        return s;
    }

    static String escapeLike(String s) {
        return s.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
}
