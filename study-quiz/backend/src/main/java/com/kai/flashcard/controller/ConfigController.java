package com.kai.flashcard.controller;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.flashcard.config.AppProperties;

/** Settings for the UI: user-service address for sign-in / token refresh. */
@RestController
public class ConfigController {

    private final AppProperties props;

    public ConfigController(AppProperties props) {
        this.props = props;
    }

    @GetMapping("/api/config")
    public Map<String, Object> config() {
        return Map.of("authUrl", props.auth().publicUrl());
    }
}
