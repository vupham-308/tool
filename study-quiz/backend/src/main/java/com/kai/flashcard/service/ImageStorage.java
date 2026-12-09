package com.kai.flashcard.service;

/** Where question images are kept (R2 in production, an in-memory map in tests). */
public interface ImageStorage {

    void put(String key, String contentType, byte[] body);

    void delete(String key);

    /** Address the browser is redirected to in order to show the image. */
    String viewUrl(String key, String contentType);
}
