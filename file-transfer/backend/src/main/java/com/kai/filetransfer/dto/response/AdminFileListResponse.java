package com.kai.filetransfer.dto.response;

import java.util.List;

/** One page of files for ADMIN (all users), newest first. */
public record AdminFileListResponse(List<AdminFileResponse> items, long total, int page, int size) {
}
