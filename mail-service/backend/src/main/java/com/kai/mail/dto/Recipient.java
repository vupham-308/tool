package com.kai.mail.dto;

/** An e-mail address with an optional display name. */
public record Recipient(String email, String name) {
}
