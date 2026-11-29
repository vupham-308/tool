package com.kai.filetransfer.dto.response;

import java.util.List;

public record FileListResponse(List<FileResponse> items, long usedBytes, long quotaBytes, long total) {
}
