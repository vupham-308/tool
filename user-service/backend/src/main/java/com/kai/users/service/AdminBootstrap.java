package com.kai.users.service;

import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

import com.kai.users.config.AppProperties;
import com.kai.users.exception.ApiException;
import com.kai.users.model.Role;
import com.kai.users.model.User;

/**
 * On startup, if the system has no ADMIN yet: creates (or promotes) the ADMIN_EMAIL account.
 * Skipped once an ADMIN exists, so the environment variables can stay in place.
 */
@Component
public class AdminBootstrap implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(AdminBootstrap.class);

    private final UserService users;
    private final AppProperties props;

    public AdminBootstrap(UserService users, AppProperties props) {
        this.users = users;
        this.props = props;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (users.hasAdmin()) return;
        AppProperties.Admin a = props.admin();
        if (a == null || a.email() == null || a.email().isBlank()) {
            log.warn("No ADMIN exists yet. Set ADMIN_EMAIL and ADMIN_PASSWORD and restart to create the first ADMIN account.");
            return;
        }
        Optional<User> existing = users.findByEmail(a.email());
        if (existing.isPresent()) {
            users.promoteToAdmin(existing.get().getId());
            log.info("Promoted {} to ADMIN.", existing.get().getEmail());
            return;
        }
        if (a.password() == null || a.password().isBlank()) {
            log.warn("ADMIN_PASSWORD (at least 8 characters) is required to create ADMIN {}.", a.email());
            return;
        }
        try {
            User u = users.create(a.email(), a.password(), a.displayName(), Role.ADMIN);
            log.info("Created the first ADMIN: {}. Change the password after signing in.", u.getEmail());
        } catch (ApiException e) {
            log.error("Could not create ADMIN {}: {}", a.email(), e.getMessage());
        }
    }
}
