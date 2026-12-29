package com.kai.japanese.service;

import com.kai.nihongo.KaiNihongo;
import java.io.IOException;
import java.nio.file.Path;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.slf4j.LoggerFactory;

@Component
@ConditionalOnProperty(name = "kai.dictionary")
final class KaiReviewer implements TextReviewer, AutoCloseable {
    private final KaiNihongo engine;
    KaiReviewer(@Value("${kai.dictionary}") String path) throws IOException {
        engine = new KaiNihongo(Path.of(path));
    }

    public Review review(String reference, String typed, String profile) {
        try {
            var r = engine.grade(reference, typed, profile);
            return new Review(r.status().name(), r.message(), r.suggestion(), r.start(), r.end());
        } catch (RuntimeException ex) {
            LoggerFactory.getLogger(KaiReviewer.class).warn("Review unavailable for {} ({})", profile, ex.getClass().getSimpleName());
            return null;
        }
    }

    public void close() throws IOException { engine.close(); }
}
