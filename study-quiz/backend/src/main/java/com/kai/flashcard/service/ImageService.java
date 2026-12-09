package com.kai.flashcard.service;

import java.io.IOException;
import java.time.Clock;
import java.time.Duration;
import java.util.HashSet;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.exception.ApiException;
import com.kai.flashcard.model.QuestionImage;
import com.kai.flashcard.repository.QuestionImageRepository;

/**
 * Pictures attached to questions: upload (checked by content, not by the name / type the browser claims), the
 * address to show one, and the cleanup of images no question uses any more.
 */
@Service
public class ImageService {

    private static final Logger log = LoggerFactory.getLogger(ImageService.class);
    /** An unused image is kept this long after upload (time to finish editing / importing and save the set). */
    static final Duration KEEP_UNUSED = Duration.ofDays(1);
    private static final int CLEANUP_BATCH = 500;
    private static final Pattern REF = Pattern.compile(
            "img:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})");

    /** A detected image format. */
    record Format(String contentType, String ext) {
    }

    private final QuestionImageRepository images;
    private final ObjectProvider<ImageStorage> storage;
    private final AppProperties.Images cfg;
    private final Clock clock;

    public ImageService(QuestionImageRepository images, ObjectProvider<ImageStorage> storage, AppProperties props,
                        Clock clock) {
        this.images = images;
        this.storage = storage;
        this.cfg = props.images();
        this.clock = clock;
    }

    /** Saves an uploaded picture (verified accounts only); returns its reference "img:&lt;uuid&gt;" to put in a question. */
    public String upload(Caller caller, MultipartFile file) {
        if (!caller.canUseMedia()) throw noMedia();
        ImageStorage store = store();
        if (file == null || file.isEmpty()) throw new ApiException(HttpStatus.BAD_REQUEST, "No image was sent.");
        long max = cfg.maxBytes().toBytes();
        if (file.getSize() > max) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Image is too large (max " + cfg.maxBytes().toMegabytes() + " MB).");
        }
        byte[] body;
        try {
            body = file.getBytes();
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Could not read the image.");
        }
        Format f = detect(body);
        if (f == null) throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Only PNG, JPEG, WebP and GIF images are accepted.");
        if (images.countByOwnerId(caller.userId()) >= cfg.maxPerUser()) {
            throw new ApiException(HttpStatus.CONFLICT, "You have reached the limit of " + cfg.maxPerUser() + " uploaded images.");
        }
        long quota = cfg.maxBytesPerUser().toBytes();
        if (images.sumBytesByOwnerId(caller.userId()) + body.length > quota) {
            throw new ApiException(HttpStatus.CONFLICT, "Your uploaded images would exceed " + cfg.maxBytesPerUser().toMegabytes()
                    + " MB. Remove pictures from old questions (unused ones are deleted after a day) and try again.");
        }

        UUID id = UUID.randomUUID();   // random (not time based): the id alone lets anyone view the image
        String key = prefix() + id + f.ext();
        store.put(key, f.contentType(), body);
        images.save(new QuestionImage(id, caller.userId(), key, f.contentType(), body.length, clock.instant()));
        return QuestionRules.IMAGE_PREFIX + id;
    }

    /** Address the browser loads the image from (short-lived unless a public URL is set); empty when it does not exist. */
    public Optional<String> viewUrl(UUID id) {
        ImageStorage store = storage.getIfAvailable();
        if (store == null) return Optional.empty();
        return images.findById(id).map(i -> store.viewUrl(i.getStorageKey(), i.getContentType()));
    }

    /**
     * A question's picture when a set is saved. Keeping the picture it already had is always fine (a plain USER may
     * edit a shared set that has pictures). Adding or changing one: verified accounts only, and an uploaded image
     * ("img:&lt;uuid&gt;") must exist. index: position in the set, for the message.
     */
    public void checkQuestionImage(Caller caller, String image, String before, int index) {
        if (image == null || image.equals(before)) return;
        String at = "Question " + (index + 1) + ": ";
        if (!caller.canUseMedia()) {
            throw new ApiException(HttpStatus.FORBIDDEN, at + "only verified accounts can add pictures to questions.");
        }
        if (image.startsWith(QuestionRules.IMAGE_PREFIX)
                && !images.existsById(UUID.fromString(image.substring(QuestionRules.IMAGE_PREFIX.length())))) {
            throw new ApiException(HttpStatus.BAD_REQUEST, at + "the uploaded picture no longer exists, add it again.");
        }
    }

    private static ApiException noMedia() {
        return new ApiException(HttpStatus.FORBIDDEN,
                "Only verified accounts can upload pictures. Ask an administrator to verify your account.");
    }

    public boolean publicUrls() {
        return cfg.publicUrl() != null && !cfg.publicUrl().isBlank();
    }

    /** Hourly: deletes images uploaded more than a day ago that no question refers to. */
    @Scheduled(initialDelayString = "PT10M", fixedDelayString = "PT1H")
    public void scheduledCleanup() {
        try {
            int n = cleanup();
            if (n > 0) log.info("Deleted {} unused question images", n);
        } catch (RuntimeException e) {
            log.warn("Question image cleanup failed: {}", e.getMessage());
        }
    }

    /** Deletes unused old images (one batch); returns how many. */
    public int cleanup() {
        ImageStorage store = storage.getIfAvailable();
        if (store == null) return 0;
        List<QuestionImage> old = images.findByCreatedAtBeforeOrderByCreatedAtAsc(
                clock.instant().minus(KEEP_UNUSED), PageRequest.of(0, CLEANUP_BATCH));
        if (old.isEmpty()) return 0;
        Set<String> used = new HashSet<>();
        for (String content : images.contentsWithUploadedImage()) {
            Matcher m = REF.matcher(content);
            while (m.find()) used.add(m.group(1));
        }
        int deleted = 0;
        for (QuestionImage i : old) {
            if (used.contains(i.getId().toString())) continue;
            store.delete(i.getStorageKey());
            images.delete(i);
            deleted++;
        }
        return deleted;
    }

    /** The image format from the first bytes; null when it is not an accepted picture. */
    static Format detect(byte[] b) {
        if (starts(b, 0, 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A)) return new Format("image/png", ".png");
        if (starts(b, 0, 0xFF, 0xD8, 0xFF)) return new Format("image/jpeg", ".jpg");
        if (starts(b, 0, 'G', 'I', 'F', '8')) return new Format("image/gif", ".gif");
        if (starts(b, 0, 'R', 'I', 'F', 'F') && starts(b, 8, 'W', 'E', 'B', 'P')) return new Format("image/webp", ".webp");
        return null;
    }

    private static boolean starts(byte[] b, int at, int... sig) {
        if (b.length < at + sig.length) return false;
        for (int i = 0; i < sig.length; i++) if ((b[at + i] & 0xFF) != sig[i]) return false;
        return true;
    }

    private ImageStorage store() {
        ImageStorage s = storage.getIfAvailable();
        if (s == null) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE,
                    "Image upload is not enabled on this server. Use an https:// image link instead.");
        }
        return s;
    }

    private String prefix() {
        String p = cfg.prefix() == null ? "" : cfg.prefix().strip();
        return p.isEmpty() || p.endsWith("/") ? p : p + "/";
    }
}
