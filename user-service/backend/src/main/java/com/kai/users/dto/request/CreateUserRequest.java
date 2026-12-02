package com.kai.users.dto.request;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import com.kai.users.model.Role;

/** ADMIN creates a user. Empty role = USER. sendEmail: welcome e-mail with the password (empty = yes). */
public record CreateUserRequest(
        @NotBlank(message = "Email is required.") @Email(message = "Invalid email address.") @Size(max = 254) String email,
        @NotBlank(message = "Password is required.") String password,
        @NotBlank(message = "Display name is required.") String displayName,
        Role role,
        Boolean sendEmail) {
    /** Trims spaces before @Email validation (admins often paste emails with spaces). */
    public CreateUserRequest {
        if (email != null) email = email.strip();
    }
}
