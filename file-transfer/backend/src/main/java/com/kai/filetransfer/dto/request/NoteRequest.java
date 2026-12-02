package com.kai.filetransfer.dto.request;

/** New note: the text and how long to keep it (minutes). */
public record NoteRequest(String text, Long retentionMinutes) {
}
