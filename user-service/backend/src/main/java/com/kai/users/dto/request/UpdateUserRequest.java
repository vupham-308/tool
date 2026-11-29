package com.kai.users.dto.request;

import com.kai.users.model.Role;

/** ADMIN edits a user: null fields stay unchanged. */
public record UpdateUserRequest(String displayName, Role role, Boolean enabled) {
}
