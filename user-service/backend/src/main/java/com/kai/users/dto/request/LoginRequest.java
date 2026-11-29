package com.kai.users.dto.request;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

/** Optional deviceName (e.g. "Office laptop"); empty means it is guessed from the User-Agent. */
public record LoginRequest(
        @NotBlank(message = "Email is required.") String email,
        @NotBlank(message = "Password is required.") String password,
        @Size(max = 100) String deviceName) {
}
