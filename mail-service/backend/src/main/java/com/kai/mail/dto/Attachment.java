package com.kai.mail.dto;

/** A file sent with the e-mail: name (with extension) + content in base64. */
public record Attachment(String name, String content) {
}
