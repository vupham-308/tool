package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.ByteArrayInputStream;
import java.nio.file.Files;
import java.nio.file.Path;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import com.kai.filetransfer.exception.ApiException;

class JobServiceTest {

    @Test
    void extensionFromTypeOrFileName() {
        assertThat(JobService.extension("application/pdf", null)).isEqualTo("pdf");
        assertThat(JobService.extension("application/vnd.openxmlformats-officedocument.wordprocessingml.document", null)).isEqualTo("docx");
        assertThat(JobService.extension("application/octet-stream", "attachment; filename=\"a.DOCX\"")).isEqualTo("docx");
        assertThat(JobService.extension("application/octet-stream", "attachment; filename*=UTF-8''b%E1.odt")).isEqualTo("odt");
        assertThat(JobService.extension("application/octet-stream", null)).isEqualTo("bin");
    }

    @Test
    void uploadIsLimited(@TempDir Path dir) throws Exception {
        Path to = dir.resolve("x");
        assertThat(JobService.copyLimited(new ByteArrayInputStream(new byte[10]), to, 10)).isEqualTo(10);
        assertThat(Files.size(to)).isEqualTo(10);
        assertThatThrownBy(() -> JobService.copyLimited(new ByteArrayInputStream(new byte[11]), to, 10))
                .isInstanceOf(ApiException.class);
        assertThatThrownBy(() -> JobService.copyLimited(new ByteArrayInputStream(new byte[0]), to, 10))
                .isInstanceOf(ApiException.class);
    }
}
