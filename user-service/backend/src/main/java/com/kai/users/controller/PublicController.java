package com.kai.users.controller;

import java.util.Map;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.users.security.JwtKeys;

@RestController
public class PublicController {

    private final JwtKeys keys;

    public PublicController(JwtKeys keys) {
        this.keys = keys;
    }

    /** Public keys so other services verify JWTs themselves (jwk-set-uri), without calling this service again. */
    @GetMapping("/.well-known/jwks.json")
    public ResponseEntity<Map<String, Object>> jwks() {
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(java.time.Duration.ofMinutes(10))).body(keys.publicJwks());
    }

    @GetMapping("/api/health")
    public Map<String, String> health() {
        return Map.of("status", "ok");
    }
}
