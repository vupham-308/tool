package com.kai.users.dto.request;

/** Step 2 of a password change: the requestId from step 1 and the 6-digit code from the e-mail. */
public record ConfirmPasswordRequest(String requestId, String code) {
}
