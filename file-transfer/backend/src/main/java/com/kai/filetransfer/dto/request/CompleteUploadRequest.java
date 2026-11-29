package com.kai.filetransfer.dto.request;

import java.util.List;

import com.kai.filetransfer.client.R2Client;

public record CompleteUploadRequest(List<R2Client.Part> parts) {
}
