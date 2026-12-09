package com.kai.flashcard.controller;

import java.net.URI;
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
 * POST /api/images        multipart "file" (signed in) -> { "ref": "img:&lt;uuid&gt;" } to put in a question's "image"
 * GET  /api/images/{id}   public (an img tag sends no token; the id is random): 302 to the stored file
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

    @GetMapping("/{id}")
    public ResponseEntity<Void> view(@PathVariable UUID id) {
        String url = images.viewUrl(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Image not found."));
        // Public URL: stable, cache for a day. Presigned URL: valid at least an hour, cache half of that.
        CacheControl cache = images.publicUrls()
                ? CacheControl.maxAge(Duration.ofDays(1)).cachePublic()
                : CacheControl.maxAge(Duration.ofMinutes(30)).cachePrivate();
        return ResponseEntity.status(HttpStatus.FOUND).location(URI.create(url)).cacheControl(cache).build();
    }

    private static Caller caller(Jwt jwt) {
        try {
            return Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"));
        } catch (RuntimeException e) {
            throw new ApiException(HttpStatus.UNAUTHORIZED, "Invalid session, please sign in again.");
        }
    }
}
