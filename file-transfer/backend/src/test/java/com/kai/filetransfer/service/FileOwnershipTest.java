package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;

/** User APIs only touch the caller's own files (even for ADMIN); ADMIN deletes other people's files via adminDelete. */
class FileOwnershipTest {

    private static final Instant NOW = Instant.parse("2026-11-27T10:00:00Z");
    private final UUID owner = UUID.randomUUID();
    private final UUID admin = UUID.randomUUID();
    private final StoredFileRepository repo = mock(StoredFileRepository.class);
    private final R2Client r2 = mock(R2Client.class);
    private final FileService files = new FileService(repo, mock(AppProperties.class), r2, Clock.fixed(NOW, ZoneOffset.UTC));

    private StoredFile file() {
        StoredFile f = new StoredFile(UUID.randomUUID(), owner, "owner@test.vn", "files/2026/11/x", "a.pdf",
                "application/pdf", 10, StoredFile.Kind.KEEP, 60L, 5 * 1024 * 1024, 1, null, "share-token",
                NOW.minusSeconds(60), NOW.plusSeconds(3600));
        when(repo.findById(f.getId())).thenReturn(Optional.of(f));
        return f;
    }

    @Test
    void adminCannotTouchOthersFilesThroughUserApi() {
        StoredFile f = file();
        FileService.Caller adminCaller = new FileService.Caller(admin, "admin@test.vn", true);
        assertThatThrownBy(() -> files.delete(adminCaller, f.getId()))
                .isInstanceOf(ApiException.class)
                .satisfies(e -> assertThat(((ApiException) e).getStatus()).isEqualTo(HttpStatus.NOT_FOUND));
        assertThatThrownBy(() -> files.extend(adminCaller, f.getId(), 30L)).isInstanceOf(ApiException.class);
        verify(r2, never()).delete(anyString());
    }

    @Test
    void ownerDeletesOwnFile() {
        StoredFile f = file();
        files.delete(new FileService.Caller(owner, "owner@test.vn", false), f.getId());
        verify(r2).delete("files/2026/11/x");
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
    }

    @Test
    void adminDeleteRemovesAnyFile() {
        StoredFile f = file();
        files.adminDelete(f.getId());
        verify(r2).delete("files/2026/11/x");
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
        assertThatThrownBy(() -> files.adminDelete(UUID.randomUUID())).isInstanceOf(ApiException.class);
    }
}
