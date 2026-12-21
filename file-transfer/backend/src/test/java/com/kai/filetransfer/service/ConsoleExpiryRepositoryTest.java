package com.kai.filetransfer.service;

import static org.assertj.core.api.Assertions.assertThat;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.orm.jpa.DataJpaTest;
import org.springframework.data.domain.PageRequest;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;

@DataJpaTest
class ConsoleExpiryRepositoryTest {
    @Autowired StoredFileRepository repo;

    private StoredFile file(StoredFile.Kind kind, Long minutes, boolean ready) {
        Instant old = Instant.parse("2026-01-01T00:00:00Z");
        String id = UUID.randomUUID().toString();
        StoredFile f = new StoredFile(UUID.randomUUID(), UUID.randomUUID(), "t@test.vn", "console/" + id,
                "hdn-console__code__Test.txt", "text/plain", 10, kind, minutes, 5242880, 1,
                "upload", id, old, old);
        if (ready) f.ready(old);
        return repo.saveAndFlush(f);
    }

    @Test void sweepKeepsPermanentFilesButFindsAbandonedUploadsAndExpiredOrdinaryFiles() {
        StoredFile permanent = file(StoredFile.Kind.KEEP, 0L, true);
        StoredFile abandoned = file(StoredFile.Kind.KEEP, 0L, false);
        StoredFile ordinary = file(StoredFile.Kind.KEEP, 60L, true);
        StoredFile temp = file(StoredFile.Kind.TEMP, null, true);
        assertThat(repo.findExpired(StoredFile.Status.DELETED, Instant.parse("2026-12-21T00:00:00Z"), PageRequest.of(0, 100)))
                .contains(abandoned, ordinary, temp).doesNotContain(permanent);
    }
}
