package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

import org.junit.jupiter.api.Test;

import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.model.Note;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.NoteRepository;
import com.kai.filetransfer.repository.StoredFileRepository;

/** A Redis "expired" event deletes the file / note only if the database says it expired; otherwise it is re-armed. */
class ExpiryTest {

    private static final Instant NOW = Instant.parse("2026-12-03T10:00:00Z");
    private final StoredFileRepository fileRepo = mock(StoredFileRepository.class);
    private final NoteRepository noteRepo = mock(NoteRepository.class);
    private final R2Client r2 = mock(R2Client.class);
    private final Clock clock = Clock.fixed(NOW, ZoneOffset.UTC);
    private final FileService files = new FileService(fileRepo, mock(AppProperties.class), r2, clock);
    private final NoteService notes = new NoteService(noteRepo, mock(AppProperties.class), clock);
    private final List<String> scheduled = new ArrayList<>();
    private final ExpiryHandler handler = new ExpiryHandler(files, notes);

    {
        ExpiryScheduler rec = new ExpiryScheduler() {
            @Override public void schedule(Kind kind, UUID id, Instant at) { scheduled.add(kind + " " + id + " " + at); }
            @Override public void cancel(Kind kind, UUID id) { scheduled.add("cancel " + kind + " " + id); }
        };
        files.setExpiry(rec);
        notes.setExpiry(rec);
    }

    private StoredFile file(Instant expiresAt) {
        StoredFile f = new StoredFile(UUID.randomUUID(), UUID.randomUUID(), "a@test.vn", "files/2026/12/x", "a.pdf",
                "application/pdf", 10, StoredFile.Kind.KEEP, 5L, 5 * 1024 * 1024, 1, null, "tok", NOW.minusSeconds(600), expiresAt);
        f.ready(expiresAt);
        when(fileRepo.findById(f.getId())).thenReturn(Optional.of(f));
        return f;
    }

    @Test
    void expiredFileIsDeletedFromR2() {
        StoredFile f = file(NOW.minusSeconds(1));
        handler.expired("ft:exp:file:" + f.getId());
        verify(r2).delete("files/2026/12/x");
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.DELETED);
    }

    @Test
    void extendedFileIsKeptAndRearmed() {
        Instant later = NOW.plusSeconds(3600);
        StoredFile f = file(later);
        handler.expired("ft:exp:file:" + f.getId());
        verify(r2, never()).delete(anyString());
        assertThat(f.getStatus()).isEqualTo(StoredFile.Status.READY);
        assertThat(scheduled).containsExactly("FILE " + f.getId() + " " + later);
    }

    @Test
    void expiredNoteIsDeletedAndLiveOneRearmed() {
        Note old = new Note(UUID.randomUUID(), UUID.randomUUID(), "x", NOW.minusSeconds(600), 5);
        Note live = new Note(UUID.randomUUID(), UUID.randomUUID(), "y", NOW, 60);
        when(noteRepo.findById(old.getId())).thenReturn(Optional.of(old));
        when(noteRepo.findById(live.getId())).thenReturn(Optional.of(live));
        handler.expired("ft:exp:note:" + old.getId());
        handler.expired("ft:exp:note:" + live.getId());
        verify(noteRepo).delete(old);
        verify(noteRepo, never()).delete(live);
        assertThat(scheduled).containsExactly("NOTE " + live.getId() + " " + live.getExpiresAt());
    }

    @Test
    void otherKeysAreIgnored() {
        handler.expired("pwchange:123");
        handler.expired("ft:exp:file:not-a-uuid");
        handler.expired("ft:exp:something:" + UUID.randomUUID());
        verify(r2, never()).delete(anyString());
    }

    @Test
    void keyFormat() {
        UUID id = UUID.randomUUID();
        assertThat(RedisExpiry.key(ExpiryScheduler.Kind.FILE, id)).isEqualTo("ft:exp:file:" + id);
        assertThat(RedisExpiry.key(ExpiryScheduler.Kind.NOTE, id)).isEqualTo("ft:exp:note:" + id);
    }

    @Test
    void onlySafeTypesArePreviewedInline() {
        assertThat(FileService.viewable("image/png")).isTrue();
        assertThat(FileService.viewable("VIDEO/MP4")).isTrue();
        assertThat(FileService.viewable("application/pdf")).isTrue();
        assertThat(FileService.viewable("image/svg+xml")).isFalse();
        assertThat(FileService.viewable("text/html")).isFalse();
        assertThat(FileService.viewable("application/octet-stream")).isFalse();
        assertThat(FileService.viewable(null)).isFalse();
    }
}
