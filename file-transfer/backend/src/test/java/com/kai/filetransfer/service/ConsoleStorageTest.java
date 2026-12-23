package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

import java.time.*;
import java.util.*;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.util.unit.DataSize;
import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.dto.response.FileResponse;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;

class ConsoleStorageTest {
    private static final Instant NOW = Instant.parse("2026-12-21T00:00:00Z");
    private final StoredFileRepository repo = mock(StoredFileRepository.class);
    private final R2Client r2 = mock(R2Client.class);
    private final ExpiryScheduler expiry = mock(ExpiryScheduler.class);
    private final FileService files;
    private final FileService.Caller verified = FileService.Caller.of(UUID.randomUUID(), "v@test.vn", "VERIFIED_USER");

    ConsoleStorageTest() {
        AppProperties props = mock(AppProperties.class);
        when(props.storage()).thenReturn(new AppProperties.Storage("a", null, "b", "k", "s", DataSize.ofMegabytes(500),
                Duration.ofMinutes(5), Duration.ofDays(90), DataSize.ofMegabytes(20), DataSize.ofMegabytes(5), DataSize.ofMegabytes(100)));
        files = new FileService(repo, props, r2, Clock.fixed(NOW, ZoneOffset.UTC));
        files.setExpiry(expiry);
        when(repo.save(any())).thenAnswer(i -> i.getArgument(0));
        when(r2.createMultipartUpload(anyString(), anyString())).thenReturn("upload");
        when(r2.presignUploadPart(anyString(), anyString(), anyInt(), any())).thenReturn("https://upload.test");
    }

    private StoredFile start(FileService.Caller caller, String name, Long minutes) {
        StoredFile f = files.start(caller, name, 10, "text/plain", StoredFile.Kind.KEEP, minutes).file();
        when(repo.findById(f.getId())).thenReturn(Optional.of(f));
        return f;
    }

    @Test void verifiedAndAdminConsoleFilesArePermanentAfterCompletion() {
        for (var caller : List.of(verified, FileService.Caller.of(UUID.randomUUID(), "admin@test.vn", "ADMIN"))) {
            StoredFile f = start(caller, "hdn-console__poll__Test.txt", null);
            assertThat(f.getObjectKey()).startsWith("console/");
            assertThat(f.isPermanent()).isFalse();
            assertThat(f.getExpiresAt()).isEqualTo(NOW.plusSeconds(3600));
            when(r2.size(f.getObjectKey())).thenReturn(OptionalLong.of(10));
            files.complete(caller, f.getId(), List.of(new R2Client.Part(1, "etag")));
            assertThat(f.isPermanent()).isTrue();
            assertThat(f.isAvailable(NOW.plus(Duration.ofDays(36500)))).isTrue();
            assertThat(FileResponse.of(f).expiresAt()).isNull();
            verify(expiry).cancel(ExpiryScheduler.Kind.FILE, f.getId());
            files.expireOne(f.getId());
            verify(r2, never()).delete(f.getObjectKey());
            files.extend(caller, f.getId(), 5L);
            assertThat(f.isPermanent()).isTrue();
            files.delete(caller, f.getId());
            verify(r2).delete(f.getObjectKey());
            assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
        }
    }

    @Test void basicUserCannotSaveConsoleOrFinishUploadAfterRoleRevoked() {
        var basic = FileService.Caller.of(verified.id(), verified.email(), "USER");
        assertThatThrownBy(() -> start(basic, "hdn-console__code__Test.txt", 60L))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.FORBIDDEN));
        StoredFile f = start(verified, "hdn-console__code__Test.txt", null);
        assertThatThrownBy(() -> files.complete(basic, f.getId(), List.of(new R2Client.Part(1, "etag"))))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.FORBIDDEN));
    }

    @Test void ordinaryFilesStillExpireAndCannotRequestPermanentRetention() {
        assertThatThrownBy(() -> start(verified, "ordinary.txt", 0L)).isInstanceOf(ApiException.class);
        StoredFile f = start(verified, "ordinary.txt", 60L);
        assertThat(f.getObjectKey()).startsWith("files/");
        when(r2.size(f.getObjectKey())).thenReturn(OptionalLong.of(10));
        files.complete(verified, f.getId(), List.of(new R2Client.Part(1, "etag")));
        assertThat(FileResponse.of(f).expiresAt()).isEqualTo(NOW.plusSeconds(3600));
        assertThat(f.isAvailable(NOW.plus(Duration.ofDays(91)))).isFalse();
    }

    @Test void explicitSourceSeparatesMyFileFromTheLegacyConsoleFilenameConvention() {
        StoredFile ordinary = files.start(verified, "hdn-console__code__Example.txt", 10, "text/plain",
                StoredFile.Kind.KEEP, 60L, null, StoredFile.SourceFeature.MY_FILE).file();
        assertThat(FileResponse.of(ordinary).sourceFeature()).isEqualTo(StoredFile.SourceFeature.MY_FILE);
        assertThat(ordinary.getObjectKey()).startsWith("files/");
        assertThat(ordinary.getRetentionMinutes()).isEqualTo(60L);
        StoredFile console = files.start(verified, "hdn-console__code__Example.txt", 10, "text/plain",
                StoredFile.Kind.KEEP, null, null, StoredFile.SourceFeature.MY_CONSOLE).file();
        assertThat(console.getSourceFeature()).isEqualTo(StoredFile.SourceFeature.MY_CONSOLE);
        assertThat(console.getObjectKey()).startsWith("console/");
        when(repo.findByOwnerIdAndSourceFeatureAndStatusInOrderByCreatedAtDesc(eq(verified.id()),
                eq(StoredFile.SourceFeature.MY_FILE), anyCollection())).thenReturn(List.of(ordinary));
        assertThat(files.mine(verified, StoredFile.SourceFeature.MY_FILE)).containsExactly(ordinary);
    }

    @Test void savingATemporaryTransferMovesItToMyFile() {
        StoredFile f = files.start(verified, "example.txt", 10, "text/plain", StoredFile.Kind.TEMP,
                null, null, StoredFile.SourceFeature.DEVICE_TRANSFER).file();
        assertThat(f.getSourceFeature()).isEqualTo(StoredFile.SourceFeature.DEVICE_TRANSFER);
        f.ready(NOW.plusSeconds(60));
        when(repo.findById(f.getId())).thenReturn(Optional.of(f));
        assertThat(files.extend(verified, f.getId(), 60L).getSourceFeature()).isEqualTo(StoredFile.SourceFeature.MY_FILE);
    }

    @Test void abandonedConsoleUploadsExpireAndQuotaStillApplies() {
        StoredFile f = start(verified, "hdn-console__code__Test.txt", null);
        f.setExpiresAt(NOW.minusSeconds(5));
        files.expireOne(f.getId());
        verify(r2).abortMultipartUpload(f.getObjectKey(), "upload");
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
        when(repo.usedBytes(verified.id(), StoredFile.Status.DELETED)).thenReturn(20L * 1024 * 1024);
        assertThatThrownBy(() -> start(verified, "hdn-console__code__Full.txt", null))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.PAYLOAD_TOO_LARGE));
    }

    @Test void failedExplicitDeleteRemainsRetryable() {
        StoredFile f = start(verified, "hdn-console__code__Test.txt", null);
        f.ready(NOW);
        doThrow(new R2Client.R2Exception("offline")).doNothing().when(r2).delete(f.getObjectKey());
        files.delete(verified, f.getId());
        assertThat(f.isPermanent()).isFalse();
        assertThat(f.isAvailable(NOW)).isFalse();
        files.expireOne(f.getId());
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
    }
}
