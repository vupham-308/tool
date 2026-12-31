package com.kai.japanese.service;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.file.Path;
import java.util.concurrent.Semaphore;
import java.util.regex.Pattern;
import com.kai.japanese.exception.ApiException;
import com.kai.nihongo.TinyAsr;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = {"kai.asr-directory", "kai.dictionary"})
final class KaiSpeechTranscriber implements SpeechTranscriber {
    private static final Pattern HAN = Pattern.compile("\\p{IsHan}");
    private final Semaphore worker = new Semaphore(1);
    private final TinyAsr asr;
    private final KaiReviewer reviewer;

    KaiSpeechTranscriber(@Value("${kai.asr-directory}") String path, KaiReviewer reviewer) throws IOException {
        Path dir = Path.of(path);
        boolean windows = System.getProperty("os.name").startsWith("Windows");
        Path executable = dir.resolve(windows ? "hermes-asr.exe" : "hermes-asr");
        asr = new TinyAsr(executable, dir.resolve("ja.tzf"), dir.resolve("silero_vad.onnx"));
        this.reviewer = reviewer;
    }

    @Override
    public String transcribe(byte[] wav, Form form) {
        if (!worker.tryAcquire()) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Máy chủ đang nhận dạng. Thử lại sau vài giây.");
        try {
            if (form == Form.HIRAGANA) {
                return asr.transcribe(new ByteArrayInputStream(wav), TinyAsr.Script.HIRAGANA);
            }
            String result = asr.transcribe(new ByteArrayInputStream(wav), TinyAsr.Script.JAPANESE);
            if (result.isBlank() || form == Form.KANJI) return result;
            String kana = reviewer.kana(result);
            if (!HAN.matcher(kana).find()) return kana;
            return asr.transcribe(new ByteArrayInputStream(wav), TinyAsr.Script.HIRAGANA);
        } catch (TinyAsr.InvalidAudio ex) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Đoạn thu âm lỗi hoặc dài quá 30 giây.");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException ex) {
            throw unavailable();
        } finally {
            worker.release();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Chưa nhận dạng được giọng nói. Bạn có thể thử lại hoặc nhập bằng bàn phím.");
    }
}
