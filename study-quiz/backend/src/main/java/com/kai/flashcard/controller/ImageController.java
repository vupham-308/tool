package com.kai.flashcard.controller;

import java.time.Duration;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.service.Caller;
import com.kai.flashcard.service.ImageService;

/**
 * Pictures attached to questions.
 * <pre>
 * POST /api/images            multipart "file" (VERIFIED_USER / ADMIN) -> { "ref": "img:&lt;uuid&gt;" } for a question's "image"
 * GET  /api/images/{id}/url   signed in -> { "url", "expiresIn" }: the address an img tag loads (an img tag sends no
 *                             token, so the page asks for the address first, then shows the picture from R2)
 * </pre>
 */
@RestController
@RequestMapping("/api/images")
public class ImageController {

    private final ImageService images;

    public ImageController(ImageService images) {
        this.images = images;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, String> upload(@AuthenticationPrincipal Jwt jwt, @RequestParam("file") MultipartFile file) {
        return Map.of("ref", images.upload(caller(jwt), file));
    }

    @GetMapping("/{id}/url")
    public ResponseEntity<Map<String, Object>> url(@PathVariable UUID id) {
        String url = images.viewUrl(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Image not found."));
        // Public URL: stable. Presigned URL: valid at least an hour (signed at the start of the hour for 2 hours)
        long ttl = images.publicUrls() ? 86400 : 1800;
        return ResponseEntity.ok().cacheControl(CacheControl.maxAge(Duration.ofSeconds(ttl)).cachePrivate())
                .body(Map.of("url", url, "expiresIn", ttl));
    }

    private static Caller caller(Jwt jwt) {
        try {
            return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"), jwt.getClaimAsString("role"));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
