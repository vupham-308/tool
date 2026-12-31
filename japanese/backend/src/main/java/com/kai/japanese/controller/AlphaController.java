package com.kai.japanese.controller;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import com.kai.japanese.exception.ApiException;

import jakarta.servlet.http.HttpServletRequest;

@RestController
public class AlphaController {
    private final String endpoint;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(4)).build();

    public AlphaController(@Value("${KAI_ALPHA_URL:}") String endpoint) {
        this.endpoint = endpoint;
    }

    @PostMapping(path = "/api/alpha", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> render(HttpServletRequest request) throws IOException {
        byte[] input = request.getInputStream().readNBytes(32_001);
        if (input.length > 32_000) throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Audio text is too large.");
        if (endpoint.isBlank()) throw unavailable();
        var upstream = HttpRequest.newBuilder(URI.create(endpoint))
                .timeout(Duration.ofSeconds(75))
                .header("Content-Type", MediaType.APPLICATION_JSON_VALUE)
                .POST(HttpRequest.BodyPublishers.ofByteArray(input))
                .build();
        try {
            var result = client.send(upstream, HttpResponse.BodyHandlers.ofByteArray());
            if (result.statusCode() == 429) throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "Alpha is busy.");
            if (result.statusCode() == 400) throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid audio text.");
            if (result.statusCode() != 200) throw unavailable();
            return ResponseEntity.ok().contentType(MediaType.parseMediaType("audio/wav"))
                    .header("X-Alpha-Timing", result.headers().firstValue("X-Alpha-Timing").orElse("[]"))
                    .body(result.body());
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException failed) {
            throw unavailable();
        }
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Alpha is unavailable.");
    }
}
