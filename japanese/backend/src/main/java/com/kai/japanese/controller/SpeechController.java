package com.kai.japanese.controller;

import java.io.IOException;
import java.util.Map;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.service.SpeechTranscriber;
import jakarta.servlet.http.HttpServletRequest;

@RestController
public class SpeechController {
    private static final int MAX_BYTES = 970_000;
    private final Optional<SpeechTranscriber> speech;

    SpeechController(Optional<SpeechTranscriber> speech) {
        this.speech = speech;
    }

    @PostMapping(path = "/api/transcribe", consumes = "audio/wav")
    public Map<String, String> transcribe(@RequestParam String form, HttpServletRequest request) throws IOException {
        var output = switch (form) {
            case "kana" -> SpeechTranscriber.Form.KANA;
            case "kanji" -> SpeechTranscriber.Form.KANJI;
            case "hiragana" -> SpeechTranscriber.Form.HIRAGANA;
            default -> throw new ApiException(HttpStatus.BAD_REQUEST, "Chọn kiểu chữ Kana hoặc Kanji + kana.");
        };
        var engine = speech.orElseThrow(() ->
            new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Máy chủ chưa bật nhận dạng giọng nói."));
        if (request.getContentLengthLong() > MAX_BYTES) throw tooLarge();
        byte[] wav = request.getInputStream().readNBytes(MAX_BYTES + 1);
        if (wav.length > MAX_BYTES) throw tooLarge();
        if (wav.length < 44) throw new ApiException(HttpStatus.BAD_REQUEST, "File âm thanh không hợp lệ.");
        return Map.of("text", engine.transcribe(wav, output));
    }

    private static ApiException tooLarge() {
        return new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Chỉ hỗ trợ đoạn thu âm tối đa 30 giây.");
    }
}
