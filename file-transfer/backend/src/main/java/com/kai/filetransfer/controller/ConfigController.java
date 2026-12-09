package com.kai.filetransfer.controller;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.service.FileService;

/** Settings for the browser: limits, STUN/TURN for WebRTC, sign-in, storage. */
@RestController
public class ConfigController {

    private final AppProperties props;
    private final FileService files;
    private final com.kai.filetransfer.service.JobService jobs;

    public ConfigController(AppProperties props, FileService files, com.kai.filetransfer.service.JobService jobs) {
        this.props = props;
        this.files = files;
        this.jobs = jobs;
    }

    @GetMapping("/api/config")
    public Map<String, Object> config() {
        List<Map<String, Object>> ice = new ArrayList<>();
        AppProperties.Ice cfg = props.ice();
        if (cfg != null && cfg.stun() != null && !cfg.stun().isEmpty()) {
            ice.add(Map.of("urls", cfg.stun()));
        }
        if (cfg != null && cfg.turnUrl() != null && !cfg.turnUrl().isBlank()) {
            Map<String, Object> turn = new LinkedHashMap<>();
            turn.put("urls", List.of(cfg.turnUrl().split(",")));
            turn.put("username", cfg.turnUsername() == null ? "" : cfg.turnUsername());
            turn.put("credential", cfg.turnCredential() == null ? "" : cfg.turnCredential());
            ice.add(turn);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        // Limit per send: plain USER / verified accounts (signed out: no transfer)
        out.put("maxTransfer", props.maxTransfer().toBytes());
        out.put("verifiedMaxTransfer", props.verifiedMaxTransfer().toBytes());
        out.put("maxFiles", props.maxFiles());
        // Data one room may send through the server when P2P cannot connect (text + small files)
        out.put("relayQuota", props.relayQuota().toBytes());
        out.put("roomTtlSeconds", props.roomTtl().toSeconds());
        out.put("iceServers", ice);
        out.put("authUrl", props.auth() == null ? null : props.auth().publicUrl());
        AppProperties.Storage s = props.storage();
        Map<String, Object> storage = new LinkedHashMap<>();
        storage.put("enabled", files.enabled());
        // VERIFIED_USER sends directly up to this size; larger goes through R2
        storage.put("verifiedDirectMax", s.verifiedDirectMax().toBytes());
        storage.put("tempTtlSeconds", s.tempTtl().toSeconds());
        storage.put("maxRetentionMinutes", s.maxRetention().toMinutes());
        storage.put("quotaBytes", s.userQuota().toBytes());          // verified accounts
        storage.put("basicQuotaBytes", s.quotaFor(false));            // plain USER
        out.put("storage", storage);
        // Background jobs of Edit file (results saved to "My file")
        Map<String, Object> bg = new LinkedHashMap<>();
        bg.put("enabled", jobs.enabled());
        if (props.jobs() != null) bg.put("maxInputBytes", props.jobs().maxInput().toBytes());
        out.put("jobs", bg);
        return out;
    }
}
