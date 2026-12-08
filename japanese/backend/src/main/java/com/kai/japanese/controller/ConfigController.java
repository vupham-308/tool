package com.kai.japanese.controller;

import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.config.AppProperties;

/** Public settings for the UI (user-service address for sign-in); also the deploy health check. */
@RestController
public class ConfigController {

    private final AppProperties props;

    public ConfigController(AppProperties props) {
        this.props = props;
    }

    @GetMapping("/api/config")
    public Map<String, Object> config() {
        return Map.of("authUrl", props.auth().publicUrl(), "media", props.storage().enabled());
    }
}
