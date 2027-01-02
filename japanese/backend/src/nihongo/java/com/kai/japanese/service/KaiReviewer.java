package com.kai.japanese.service;

import com.kai.nihongo.KaiNihongo;
import com.kai.nihongo.ExerciseContext;
import com.kai.nihongo.ReportedSpeech;
import java.io.IOException;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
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
        return review(reference,typed,profile,Context.EMPTY);
    }

    @Override
    public Review review(String reference, String typed, String profile, Context context) {
        try {
            var r = engine.gradeExercise(reference, typed, profile, exerciseContext(context));
            return view(r);
        } catch (RuntimeException ex) {
            LoggerFactory.getLogger(KaiReviewer.class).warn("Review unavailable for {} ({})", profile, ex.getClass().getSimpleName());
            return null;
        }
    }

    @Override public boolean supportsContext() { return true; }

    @Override
    public Map<Integer, Review> reviewParticles(List<String> parts, Map<Integer, String> references, List<String> typed) {
        return reviewParticles(parts, references, typed, Context.EMPTY);
    }

    @Override
    public Map<Integer, Review> reviewParticles(List<String> parts, Map<Integer, String> references, List<String> typed, Context context) {
        try {
            var reviews = new HashMap<Integer, Review>();
            engine.gradeParticleFieldsDetailed(parts, references, typed, exerciseContext(context)).forEach((field, details) -> {
                var result = details.result();
                reviews.put(field, new Review(result.status().name(), result.message(), result.suggestion(), result.start(),
                        result.end(), details.ruleId(), details.explanation(), details.evidence(), details.source()));
            });
            return reviews;
        } catch (RuntimeException ex) {
            LoggerFactory.getLogger(KaiReviewer.class).warn("Particle review unavailable ({})", ex.getClass().getSimpleName());
            return Map.of();
        }
    }

    private static ExerciseContext exerciseContext(Context context) {
        ReportedSpeech.Referent referent;
        try { referent = ReportedSpeech.Referent.valueOf(context.referent()); }
        catch (IllegalArgumentException ignored) { referent = ReportedSpeech.Referent.UNSPECIFIED; }
        return new ExerciseContext(context.instruction(), context.prompt(), context.turns(), referent, context.particleNotes());
    }

    private static Review view(KaiNihongo.Result result) {
        return new Review(result.status().name(), result.message(), result.suggestion(), result.start(), result.end());
    }

    String kana(String text) { return engine.toKanaKeepingKatakana(text); }

    public void close() throws IOException { engine.close(); }
}
