package com.kai.filetransfer.service;

import java.time.Clock;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.PersonalNote;
import com.kai.filetransfer.repository.PersonalNoteRepository;

@Service
@Transactional
public class PersonalNoteService {
    public static final int MAX_TITLE = 200;
    public static final int MAX_CONTENT = 100_000;
    public static final int MAX_NOTES = 200;
    private final PersonalNoteRepository repo;
    private final Clock clock;

    @Autowired
    public PersonalNoteService(PersonalNoteRepository repo) { this(repo, Clock.systemUTC()); }
    PersonalNoteService(PersonalNoteRepository repo, Clock clock) { this.repo = repo; this.clock = clock; }

    @Transactional(readOnly = true)
    public List<PersonalNote> mine(UUID owner) { return repo.findByOwnerIdOrderByUpdatedAtDesc(owner); }

    @Transactional(readOnly = true)
    public PersonalNote get(UUID owner, UUID id) {
        return repo.findById(id).filter(n -> n.getOwnerId().equals(owner))
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy ghi chú."));
    }

    /** Client-generated id makes retrying a completed create safe after a lost response. */
    public PersonalNote save(UUID owner, UUID id, String title, String content, Long version) {
        if (title == null || content == null) throw new ApiException(HttpStatus.BAD_REQUEST, "Thiếu tên hoặc nội dung ghi chú.");
        title = title.strip();
        if (title.length() > MAX_TITLE || content.length() > MAX_CONTENT) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Tên tối đa 200 ký tự; nội dung tối đa 100.000 ký tự.");
        }
        if (title.isEmpty()) title = "Ghi chú chưa đặt tên";
        PersonalNote note = repo.findById(id).orElse(null);
        if (note == null) {
            // An update to a deleted note must never recreate it silently.
            if (version != null) throw new ApiException(HttpStatus.NOT_FOUND, "Ghi chú đã bị xoá. Bạn có thể lưu thành bản mới.");
            if (repo.countByOwnerId(owner) >= MAX_NOTES) {
                throw new ApiException(HttpStatus.CONFLICT, "Bạn đã có 200 ghi chú. Xoá bớt để tạo ghi chú mới.");
            }
            return repo.saveAndFlush(new PersonalNote(id, owner, title, content, clock.instant()));
        }
        if (!note.getOwnerId().equals(owner)) throw new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy ghi chú.");
        // An identical retry succeeds without another write or version increment.
        if (note.getTitle().equals(title) && note.getContent().equals(content)) return note;
        requireVersion(note, version);
        note.edit(title, content, clock.instant());
        return repo.saveAndFlush(note);
    }

    public void delete(UUID owner, UUID id, Long version) {
        PersonalNote note = get(owner, id);
        requireVersion(note, version);
        repo.delete(note);
        repo.flush();
    }

    private void requireVersion(PersonalNote note, Long version) {
        if (version == null || !Objects.equals(note.getVersion(), version)) {
            throw new ApiException(HttpStatus.CONFLICT, "Ghi chú đã thay đổi ở tab hoặc máy khác. Tải bản mới hoặc lưu thành bản sao.");
        }
    }
}
