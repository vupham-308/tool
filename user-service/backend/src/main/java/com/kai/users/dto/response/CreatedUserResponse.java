package com.kai.users.dto.response;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

/**
 * The new user (same fields as UserResponse) + what happened to the welcome e-mail:
 * QUEUED (handed to mail-service), DISABLED (MAIL_API_KEY not set), SKIPPED (the admin chose not to send it).
 */
public record CreatedUserResponse(@JsonUnwrapped UserResponse user, String welcomeEmail) {
}
