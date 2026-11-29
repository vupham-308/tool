package com.kai.filetransfer.dto.response;

import java.time.Instant;

public record SharedFileResponse(String name, long size, String type, Instant expiresAt, boolean temporary) {
}
