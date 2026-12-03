package com.kai.filetransfer.service;

import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** A Redis expiry key expired ("ft:exp:file:{id}" / "ft:exp:note:{id}"): delete that item if it really expired. */
@Component
public class ExpiryHandler {

    private static final Logger log = LoggerFactory.getLogger(ExpiryHandler.class);

    private final FileService files;
    private final NoteService notes;

    public ExpiryHandler(FileService files, NoteService notes) {
        this.files = files;
        this.notes = notes;
    }

    public void expired(String key) {
        if (key == null || !key.startsWith(RedisExpiry.PREFIX)) return;
        String rest = key.substring(RedisExpiry.PREFIX.length());
        int colon = rest.indexOf(':');
        if (colon < 0) return;
        UUID id;
        try {
            id = UUID.fromString(rest.substring(colon + 1));
        } catch (IllegalArgumentException e) {
            return;
        }
        try {
            switch (rest.substring(0, colon)) {
                case "file" -> files.expireOne(id);
                case "note" -> notes.expireOne(id);
                default -> { }
            }
        } catch (RuntimeException e) {
            log.warn("Expiry of {} failed (the database sweep will retry): {}", key, e.getMessage());
        }
    }
}
