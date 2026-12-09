package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.util.unit.DataSize;

import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;

/** Results of background jobs go from the server's disk to R2: one PUT when small, in parts when large. */
class StoreResultTest {

    private static final Instant NOW = Instant.parse("2026-12-07T10:00:00Z");
    private final StoredFileRepository repo = mock(StoredFileRepository.class);
    private final R2Client r2 = mock(R2Client.class);
    private final FileService files;
    private final FileService.Caller user = new FileService.Caller(UUID.randomUUID(), "u@test.vn", false);

    StoreResultTest() {
        AppProperties props = mock(AppProperties.class);
        when(props.storage()).thenReturn(new AppProperties.Storage("acc", null, "b", "k", "s", DataSize.ofMegabytes(500),
                Duration.ofMinutes(5), Duration.ofDays(90), DataSize.ofMegabytes(20), DataSize.ofMegabytes(5),
                DataSize.ofMegabytes(100)));
        files = new FileService(repo, props, r2, Clock.fixed(NOW, ZoneOffset.UTC));
        when(repo.save(any())).thenAnswer(inv -> inv.getArgument(0));
    }

    @Test
    void plainUserHasSmallQuotaAndNoCloudSends() {
        FileService.Caller plain = FileService.Caller.of(UUID.randomUUID(), "p@test.vn", "USER");
        assertThat(plain.verified()).isFalse();
        assertThat(FileService.Caller.of(UUID.randomUUID(), "v@test.vn", "VERIFIED_USER").verified()).isTrue();
        // 100 MB in all for a plain USER (verified: 20 MB in this test's settings, so the default 100 MB is larger)
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> files.checkQuota(plain, DataSize.ofMegabytes(101).toBytes()))
                .hasMessageContaining("quota");
        files.checkQuota(plain, DataSize.ofMegabytes(99).toBytes());
        org.assertj.core.api.Assertions.assertThatThrownBy(() -> files.start(plain, "a.bin", 10, "application/octet-stream",
                StoredFile.Kind.TEMP, null)).hasMessageContaining("verified");
    }

    @Test
    void smallResultIsOnePut(@TempDir Path dir) throws Exception {
        Path f = Files.write(dir.resolve("r"), new byte[1000]);
        StoredFile s = files.storeResult(user, "a_nen.pdf", "application/pdf", f, 60);
        verify(r2).putObject(anyString(), eq("application/pdf"), any());
        verify(r2, never()).createMultipartUpload(anyString(), anyString());
        assertThat(s.getStatus()).isEqualTo(StoredFile.Status.READY);
        assertThat(s.getKind()).isEqualTo(StoredFile.Kind.KEEP);
        assertThat(s.getSizeBytes()).isEqualTo(1000);
        assertThat(s.getExpiresAt()).isEqualTo(NOW.plus(Duration.ofMinutes(60)));
    }

    @Test
    void largeResultGoesInParts(@TempDir Path dir) throws Exception {
        Path f = Files.write(dir.resolve("r"), new byte[11 * 1024 * 1024]);
        when(r2.createMultipartUpload(anyString(), anyString())).thenReturn("up1");
        when(r2.uploadPart(anyString(), eq("up1"), anyInt(), any())).thenReturn("\"etag\"");
        StoredFile s = files.storeResult(user, "b.pdf", "application/pdf", f, 60);
        verify(r2, times(3)).uploadPart(anyString(), eq("up1"), anyInt(), any());
        verify(r2).completeMultipartUpload(anyString(), eq("up1"), any());
        assertThat(s.getStatus()).isEqualTo(StoredFile.Status.READY);
    }

    @Test
    void overQuotaOrFailedUploadStoresNothing(@TempDir Path dir) throws Exception {
        when(repo.usedBytes(user.id(), StoredFile.Status.DELETED)).thenReturn(20L * 1024 * 1024 - 10);
        Path f = Files.write(dir.resolve("r"), new byte[100]);
        assertThatThrownBy(() -> files.storeResult(user, "c.pdf", "application/pdf", f, 60)).isInstanceOf(ApiException.class);
        verify(r2, never()).putObject(anyString(), anyString(), any());

        when(repo.usedBytes(user.id(), StoredFile.Status.DELETED)).thenReturn(0L);
        org.mockito.Mockito.doThrow(new R2Client.R2Exception("down")).when(r2).putObject(anyString(), anyString(), any());
        assertThatThrownBy(() -> files.storeResult(user, "c.pdf", "application/pdf", f, 60)).isInstanceOf(R2Client.R2Exception.class);
        verify(r2).delete(anyString());
    }
}
