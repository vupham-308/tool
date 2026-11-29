package com.kai.users.dto.request;

import jakarta.validation.constraints.NotBlank;

public record UpdateMeRequest(@NotBlank(message = "Display name is required.") String displayName) {
}
