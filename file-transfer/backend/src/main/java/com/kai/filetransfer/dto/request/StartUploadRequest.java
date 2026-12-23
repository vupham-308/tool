package com.kai.filetransfer.dto.request;

import com.kai.filetransfer.model.StoredFile;

public record StartUploadRequest(String name, Long size, String type, StoredFile.Kind kind, Long retentionMinutes,
                                 java.util.UUID batch, StoredFile.SourceFeature sourceFeature) {
}
