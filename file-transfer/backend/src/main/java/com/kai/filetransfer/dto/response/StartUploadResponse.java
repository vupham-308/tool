package com.kai.filetransfer.dto.response;

import java.util.Map;

public record StartUploadResponse(FileResponse file, long partSize, int partCount, Map<Integer, String> urls) {
}
