package com.kai.users.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.users.model.Role;
import com.kai.users.model.User;

public record UserResponse(UUID id, String email, String displayName, Role role, boolean enabled,
                      Instant createdAt, Instant updatedAt, Instant lastLoginAt) {
    public static UserResponse from(User u) {
        return new UserResponse(u.getId(), u.getEmail(), u.getDisplayName(), u.getRole(), u.isEnabled(),
                u.getCreatedAt(), u.getUpdatedAt(), u.getLastLoginAt());
    }
}
