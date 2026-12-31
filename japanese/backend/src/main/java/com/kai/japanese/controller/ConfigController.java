package com.kai.japanese.controller;

import java.util.Map;
import java.util.Optional;
import com.kai.japanese.service.SpeechTranscriber;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.config.AppProperties;

/** Public settings for the UI (user-service address for sign-in); also the deploy health check. */
@RestController
public class ConfigController {

    private final AppProperties props;
    private final boolean speech;

    public ConfigController(AppProperties props, Optional<SpeechTranscriber> speech) {
        this.props = props;
        this.speech = speech.isPresent();
    }

    @GetMapping("/api/config")
    public Map<String, Object> config() {
        return Map.of("authUrl", props.auth().publicUrl(), "media", props.storage().enabled(), "speech", speech);
    }
}
