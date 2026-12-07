package com.kai.filetransfer.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.filetransfer.model.PdfJob;

/** A background job. waiting: jobs ahead of it in the queue (QUEUED only). */
public record JobResponse(UUID id, String tool, String name, PdfJob.Status status, String error, UUID resultFileId,
                          long inputBytes, long retentionMinutes, Instant createdAt, Instant startedAt,
                          Instant finishedAt, Long waiting) {
    public static JobResponse of(PdfJob j, Long waiting) {
        return new JobResponse(j.getId(), j.getToolName(), j.getFileName(), j.getStatus(), j.getError(),
                j.getResultFileId(), j.getInputBytes(), j.getRetentionMinutes(), j.getCreatedAt(), j.getStartedAt(),
                j.getFinishedAt(), waiting);
    }
}
