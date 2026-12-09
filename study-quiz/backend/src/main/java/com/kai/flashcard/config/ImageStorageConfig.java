package com.kai.flashcard.config;

import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

import com.kai.flashcard.client.R2Client;
import com.kai.flashcard.client.SigV4;
import com.kai.flashcard.service.ImageStorage;

/**
 * R2 storage for question images, when app.images.* is filled in. Without it the bean is null (ImageService sees
 * no storage) and uploads answer 503; links to https images still work.
 */
@Configuration
public class ImageStorageConfig {

    @Bean
    ImageStorage r2ImageStorage(AppProperties props) {
        AppProperties.Images cfg = props.images();
        if (cfg == null || !cfg.enabled()) return null;
        R2Client r2 = new R2Client(cfg.resolvedEndpoint(), cfg.bucket(), cfg.accessKeyId(), cfg.secretAccessKey());
        String publicUrl = cfg.publicUrl() == null ? "" : cfg.publicUrl().strip().replaceAll("/+$", "");
        return new ImageStorage() {
            @Override
            public void put(String key, String contentType, byte[] body) {
                r2.putObject(key, contentType, body);
            }

            @Override
            public void delete(String key) {
                r2.delete(key);
            }

            @Override
            public String viewUrl(String key, String contentType) {
                if (!publicUrl.isEmpty()) return publicUrl + "/" + SigV4.encode(key).replace("%2F", "/");
                // Signed at the start of the hour, valid 2 hours: the URL stays the same for an hour, so it is cached
                return r2.presignView(key, contentType, Instant.now().truncatedTo(ChronoUnit.HOURS), Duration.ofHours(2));
            }
        };
    }
}
