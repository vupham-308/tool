package com.kai.filetransfer.service;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Base64;
import java.util.EnumSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.OptionalLong;
import java.util.UUID;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;
import com.kai.filetransfer.util.UuidV8;

/**
 * Files stored on R2 for VERIFIED_USER / ADMIN.
 *
 * <ul>
 *   <li>TEMP: created automatically when a send exceeds the direct limit; deleted after {@code tempTtl} (5 minutes)
 *       unless extended. Every time someone starts a download the expiry is pushed out long enough to finish.</li>
 *   <li>KEEP: the user picks how long to keep it (up to {@code maxRetention}, 90 days).</li>
 * </ul>
 *
 * The stored_files table is the source of truth; {@link #sweep()} runs every minute and deletes expired files on R2.
 * Download links check the expiry at call time, so an expired file cannot be downloaded even before it is deleted.
 * Console KEEP files use internal zero retention and the console/ prefix: no automatic expiry.
 * The bucket lifecycle rule (delete files/ after 91 days) is the last safety net for ordinary files.
 */
@Service
@Transactional
public class FileService {

    private static final Logger log = LoggerFactory.getLogger(FileService.class);
    private static final EnumSet<StoredFile.Status> ACTIVE = EnumSet.of(StoredFile.Status.UPLOADING, StoredFile.Status.READY);
    /** Uploading: expires if no new URLs are requested for 1 hour (tab closed / connection lost). */
    static final Duration UPLOAD_WINDOW = Duration.ofHours(1);
    /** Presigned URLs for each part / download link. */
    static final Duration PART_URL_TTL = Duration.ofHours(1);
    static final Duration DOWNLOAD_URL_TTL = Duration.ofMinutes(10);
    /** Slowest download speed assumed when extending a temporary file (2 MB/s). */
    static final long SLOW_DOWNLOAD_BYTES_PER_SEC = 2L * 1024 * 1024;
    static final int MAX_PARTS = 10_000;
    static final int MAX_URLS_PER_CALL = 100;
    private static final DateTimeFormatter MONTH = DateTimeFormatter.ofPattern("yyyy/MM").withZone(ZoneOffset.UTC);

    /** The caller (from the user-service JWT). */
    /** verified: VERIFIED_USER or ADMIN (larger quota, sends between two devices through R2). */
    public record Caller(UUID id, String email, boolean admin, boolean verified) {
        public Caller(UUID id, String email, boolean admin) {
            this(id, email, admin, true);
        }

        public static Caller of(UUID id, String email, String role) {
            boolean admin = "ADMIN".equals(role);
            return new Caller(id, email, admin, admin || "VERIFIED_USER".equals(role));
        }
    }

    public record Started(StoredFile file, Map<Integer, String> firstUrls) {
    }

    public record Usage(long usedBytes, long quotaBytes) {
    }

    private final StoredFileRepository repo;
    private final AppProperties.Storage cfg;
    /** Largest file sent between two devices through R2 (temporary file): the verified per-send limit. */
    private final long transferMax;
    private final R2Client r2;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();

    @Autowired
    public FileService(StoredFileRepository repo, AppProperties props) {
        this(repo, props, props.storage() != null && props.storage().enabled()
                ? new R2Client(props.storage().resolvedEndpoint(), props.storage().bucket(),
                        props.storage().accessKeyId(), props.storage().secretAccessKey())
                : null, Clock.systemUTC());
    }

    FileService(StoredFileRepository repo, AppProperties props, R2Client r2, Clock clock) {
        this.repo = repo;
        this.cfg = props.storage();
        this.transferMax = props.verifiedMaxTransfer() == null ? Long.MAX_VALUE : props.verifiedMaxTransfer().toBytes();
        this.r2 = r2;
        this.clock = clock;
    }

    /** Redis expiry keys when app.expiry.redis=true; otherwise only the database sweep. */
    private ExpiryScheduler expiry = ExpiryScheduler.NONE;

    private org.springframework.beans.factory.ObjectProvider<ExpiryScheduler> expiryProvider;

    /** Resolved when first used (no cycle with RedisExpiry's listener); absent bean = no Redis expiry. */
    @org.springframework.beans.factory.annotation.Autowired
    void setExpiryProvider(org.springframework.beans.factory.ObjectProvider<ExpiryScheduler> p) {
        this.expiryProvider = p;
    }

    /** For tests. */
    void setExpiry(ExpiryScheduler expiry) {
        this.expiry = expiry;
    }

    private ExpiryScheduler expiry() {
        ExpiryScheduler e = expiryProvider == null ? null : expiryProvider.getIfAvailable();
        return e != null ? e : expiry;
    }

    public boolean enabled() {
        return r2 != null;
    }

    /** What the bucket really holds (admin storage page; billed per page, see StorageStatsService's cache). */
    public R2Client.Usage bucketUsage(int maxPages) {
        if (r2 == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "File storage is not configured.");
        return r2.usage(maxPages);
    }

    public String bucketName() {
        return cfg == null ? null : cfg.bucket();
    }

    // ---------- upload ----------

    /**
     * Starts a (multipart) upload. For kind TEMP retentionMinutes is ignored. Returns URLs for the first parts.
     * batch: optional id shared by files uploaded together (shown as one entry in My file).
     */
    public Started start(Caller c, String name, long size, String contentType, StoredFile.Kind kind, Long retentionMinutes) {
        return start(c, name, size, contentType, kind, retentionMinutes, null);
    }

    public Started start(Caller c, String name, long size, String contentType, StoredFile.Kind kind, Long retentionMinutes,
                         UUID batch) {
        return start(c, name, size, contentType, kind, retentionMinutes, batch, null);
    }

    public Started start(Caller c, String name, long size, String contentType, StoredFile.Kind kind, Long retentionMinutes,
                         UUID batch, StoredFile.SourceFeature sourceFeature) {
        requireEnabled();
        if (size < 0) throw bad("Invalid file size.");
        if (kind == StoredFile.Kind.TEMP && !c.verified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Sending between two devices through storage needs a verified account.");
        }
        if (kind == StoredFile.Kind.TEMP && size > transferMax) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "A send between two devices is limited to " + human(transferMax) + ".");
        }
        String fileName = cleanName(name);
        if (sourceFeature == null) {
            // Older clients identify Console uploads by the filename convention.
            sourceFeature = isConsoleName(fileName) ? StoredFile.SourceFeature.MY_CONSOLE
                    : kind == StoredFile.Kind.TEMP ? StoredFile.SourceFeature.DEVICE_TRANSFER : StoredFile.SourceFeature.MY_FILE;
        }
        boolean console = sourceFeature == StoredFile.SourceFeature.MY_CONSOLE;
        if ((kind == StoredFile.Kind.TEMP) != (sourceFeature == StoredFile.SourceFeature.DEVICE_TRANSFER)) {
            throw bad("The source feature does not match the file storage kind.");
        }
        if (console && !isConsoleName(fileName)) throw bad("Invalid My Console filename.");
        if (console && !c.verified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "My Console requires a verified account.");
        }
        // Zero is reserved internally for permanent Console files; ordinary uploads still need 1..max minutes.
        if (console) retentionMinutes = 0L;
        else if (kind == StoredFile.Kind.KEEP) checkRetention(retentionMinutes);
        checkQuota(c, size);
        long partSize = partSizeFor(size, cfg.partSize().toBytes());
        int partCount = (int) Math.max(1, (size + partSize - 1) / partSize);

        Instant now = clock.instant();
        UUID id = UuidV8.next();
        String key = (console ? "console/" : "files/") + MONTH.format(now) + "/" + id;
        String type = cleanType(contentType);
        String uploadId = r2.createMultipartUpload(key, type);
        StoredFile f = new StoredFile(id, c.id(), c.email(), key, fileName, type, size, kind,
                kind == StoredFile.Kind.KEEP ? retentionMinutes : null, partSize, partCount, uploadId,
                newToken(), now, now.plus(UPLOAD_WINDOW));
        f.setSourceFeature(sourceFeature);
        f.setBatchId(batch);
        repo.save(f);
        expiry().schedule(ExpiryScheduler.Kind.FILE, id, f.getExpiresAt());   // abandoned upload: cleaned when the window ends
        List<Integer> first = new ArrayList<>();
        for (int i = 1; i <= Math.min(partCount, 10); i++) first.add(i);
        return new Started(f, urlsFor(f, first));
    }

    /** Presigned URLs for the requested parts (at most 100 per call). Also extends the upload deadline. */
    public Map<Integer, String> partUrls(Caller c, UUID id, List<Integer> partNumbers) {
        requireEnabled();
        StoredFile f = owned(c, id);
        if (f.getStatus() != StoredFile.Status.UPLOADING) throw conflict("The file is no longer being uploaded.");
        if (partNumbers == null || partNumbers.isEmpty() || partNumbers.size() > MAX_URLS_PER_CALL) {
            throw bad("Request 1–" + MAX_URLS_PER_CALL + " parts at a time.");
        }
        for (int n : partNumbers) if (n < 1 || n > f.getPartCount()) throw bad("Invalid part number: " + n);
        f.setExpiresAt(clock.instant().plus(UPLOAD_WINDOW));
        expiry().schedule(ExpiryScheduler.Kind.FILE, f.getId(), f.getExpiresAt());
        return urlsFor(f, partNumbers);
    }

    /** Joins the parts. Checks the real size on R2 matches the declared one (stops under-declaring to dodge the quota). */
    @Transactional(noRollbackFor = ApiException.class)
    public StoredFile complete(Caller c, UUID id, List<R2Client.Part> parts) {
        requireEnabled();
        StoredFile f = owned(c, id);
        if (f.getStatus() != StoredFile.Status.UPLOADING) throw conflict("The file is no longer being uploaded.");
        if (parts == null || parts.size() != f.getPartCount()) {
            throw bad("Expected " + f.getPartCount() + " parts, got " + (parts == null ? 0 : parts.size()) + ".");
        }
        List<R2Client.Part> sorted = new ArrayList<>(parts);
        sorted.sort((a, b) -> Integer.compare(a.partNumber(), b.partNumber()));
        for (int i = 0; i < sorted.size(); i++) {
            R2Client.Part p = sorted.get(i);
            if (p.partNumber() != i + 1 || p.etag() == null || p.etag().isBlank() || p.etag().length() > 200) {
                throw bad("Invalid parts list.");
            }
        }
        r2.completeMultipartUpload(f.getObjectKey(), f.getUploadId(), sorted);
        Instant now = clock.instant();
        OptionalLong actual = r2.size(f.getObjectKey());
        if (actual.isEmpty() || actual.getAsLong() != f.getSizeBytes()) {
            safeDelete(f.getObjectKey());
            f.markDeleted(now);
            throw bad("The stored file size does not match, please upload again.");
        }
        f.ready(f.getKind() == StoredFile.Kind.TEMP
                ? now.plus(cfg.tempTtl())
                : now.plus(Duration.ofMinutes(f.getRetentionMinutes())));
        if (f.isPermanent()) expiry().cancel(ExpiryScheduler.Kind.FILE, f.getId());
        else expiry().schedule(ExpiryScheduler.Kind.FILE, f.getId(), f.getExpiresAt());
        return f;
    }

    /**
     * Stores a file made on the server (result of a background job) as a kept file of the caller: uploaded to R2
     * straight from disk, in parts when large. Runs outside a transaction (uploads take a while): the row is saved
     * UPLOADING first, so the sweep cleans up after a crash midway.
     */
    @Transactional(propagation = org.springframework.transaction.annotation.Propagation.NOT_SUPPORTED)
    public StoredFile storeResult(Caller c, String name, String contentType, java.nio.file.Path file, long retentionMinutes)
            throws java.io.IOException {
        requireEnabled();
        checkRetention(retentionMinutes);
        long size = java.nio.file.Files.size(file);
        checkQuota(c, size);
        long partSize = partSizeFor(size, cfg.partSize().toBytes());
        int partCount = (int) Math.max(1, (size + partSize - 1) / partSize);
        Instant now = clock.instant();
        UUID id = UuidV8.next();
        String key = "files/" + MONTH.format(now) + "/" + id;
        String type = cleanType(contentType);
        String uploadId = partCount > 1 ? r2.createMultipartUpload(key, type) : null;
        StoredFile f = repo.save(new StoredFile(id, c.id(), c.email(), key, cleanName(name), type, size, StoredFile.Kind.KEEP,
                retentionMinutes, partSize, partCount, uploadId, newToken(), now, now.plus(UPLOAD_WINDOW)));
        try (java.io.InputStream in = java.nio.file.Files.newInputStream(file)) {
            if (uploadId == null) {
                r2.putObject(key, type, in.readAllBytes());
            } else {
                List<R2Client.Part> parts = new ArrayList<>();
                for (int n = 1; n <= partCount; n++) parts.add(new R2Client.Part(n, r2.uploadPart(key, uploadId, n, in.readNBytes((int) partSize))));
                r2.completeMultipartUpload(key, uploadId, parts);
            }
        } catch (java.io.IOException | RuntimeException e) {
            purge(f);
            repo.save(f);
            throw e;
        }
        f.ready(clock.instant().plus(Duration.ofMinutes(retentionMinutes)));
        f = repo.save(f);
        expiry().schedule(ExpiryScheduler.Kind.FILE, f.getId(), f.getExpiresAt());
        return f;
    }

    // ---------- management ----------

    @Transactional(readOnly = true)
    public List<StoredFile> mine(Caller c) {
        return repo.findByOwnerIdAndStatusInOrderByCreatedAtDesc(c.id(), ACTIVE);
    }

    @Transactional(readOnly = true)
    public List<StoredFile> mine(Caller c, StoredFile.SourceFeature sourceFeature) {
        if (sourceFeature == null) return mine(c);
        if (sourceFeature == StoredFile.SourceFeature.MY_CONSOLE && !c.verified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "My Console requires a verified account.");
        }
        return repo.findByOwnerIdAndSourceFeatureAndStatusInOrderByCreatedAtDesc(c.id(), sourceFeature, ACTIVE);
    }

    @Transactional(readOnly = true)
    public Page<StoredFile> all(Pageable pageable) {
        return repo.findByStatusIn(ACTIVE, pageable);
    }

    @Transactional(readOnly = true)
    public Usage usage(Caller c) {
        return new Usage(repo.usedBytes(c.id(), StoredFile.Status.DELETED), cfg.quotaFor(c.verified()));
    }

    /** Extend / turn a temporary file into a kept one: keep for retentionMinutes from now. */
    public StoredFile extend(Caller c, UUID id, Long retentionMinutes) {
        StoredFile f = owned(c, id);
        if (!f.isAvailable(clock.instant())) throw new ApiException(HttpStatus.GONE, "The file has expired or has not finished uploading.");
        if (f.isPermanent()) return f;
        checkRetention(retentionMinutes);
        f.keep(retentionMinutes, clock.instant().plus(Duration.ofMinutes(retentionMinutes)));
        expiry().schedule(ExpiryScheduler.Kind.FILE, f.getId(), f.getExpiresAt());
        return f;
    }

    /** Delete now. If R2 fails, the sweep job retries. */
    public void delete(Caller c, UUID id) {
        remove(owned(c, id));
    }

    /** ADMIN deletes any file (via /api/admin/files). */
    public void adminDelete(UUID id) {
        remove(repo.findById(id).orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "File not found.")));
    }

    private void remove(StoredFile f) {
        if (f.getStatus() == StoredFile.Status.DELETED) return;
        // A failed explicit delete must remain eligible for the sweep retry.
        if (f.isPermanent()) f.keep(1, clock.instant());
        f.setExpiresAt(clock.instant());
        expiry().cancel(ExpiryScheduler.Kind.FILE, f.getId());
        purge(f);
    }

    // ---------- share links (public) ----------

    @Transactional(readOnly = true)
    public StoredFile shared(String token) {
        StoredFile f = repo.findByShareToken(token == null ? "" : token).orElse(null);
        if (f == null || !f.isAvailable(clock.instant())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "The link does not exist or the file has expired.");
        }
        return f;
    }

    /** Direct R2 download URL (10 minutes). Temporary files get their expiry extended long enough to finish. */
    public String downloadUrl(String token) {
        requireEnabled();
        StoredFile f = shared(token);
        Instant now = clock.instant();
        if (f.getKind() == StoredFile.Kind.TEMP) {
            Instant needed = now.plus(cfg.tempTtl()).plusSeconds(f.getSizeBytes() / SLOW_DOWNLOAD_BYTES_PER_SEC);
            if (needed.isAfter(f.getExpiresAt())) {
                f.setExpiresAt(needed);
                expiry().schedule(ExpiryScheduler.Kind.FILE, f.getId(), needed);
            }
        }
        f.countDownload();
        return r2.presignDownload(f.getObjectKey(), f.getFileName(), DOWNLOAD_URL_TTL);
    }

    /** Types shown in the browser (previews); anything else is only downloaded. */
    private static final java.util.regex.Pattern VIEWABLE =
            java.util.regex.Pattern.compile("^(image/(png|jpeg|gif|webp|avif|bmp)|video/(mp4|webm|ogg|quicktime)|audio/[a-z0-9.+-]+|application/pdf|text/plain)$");

    public static boolean viewable(String contentType) {
        return contentType != null && VIEWABLE.matcher(contentType.toLowerCase(java.util.Locale.ROOT)).matches();
    }

    /**
     * Presigned R2 URL that shows the file in the browser (thumbnail / preview), 10 minutes. Not counted as a download.
     * 415 for types that are not previewable (they are only downloaded).
     */
    @Transactional(readOnly = true)
    public String viewUrl(String token) {
        requireEnabled();
        StoredFile f = shared(token);
        if (!viewable(f.getContentType())) {
            throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "This file type cannot be previewed.");
        }
        return r2.presignView(f.getObjectKey(), f.getFileName(), f.getContentType().toLowerCase(java.util.Locale.ROOT), DOWNLOAD_URL_TTL);
    }

    // ---------- automatic deletion ----------

    /**
     * Its Redis expiry key just expired: delete the file now if it really expired (the database decides; an expiry
     * extended meanwhile only gets its key again).
     */
    public void expireOne(UUID id) {
        StoredFile f = repo.findById(id).orElse(null);
        if (f == null || f.getStatus() == StoredFile.Status.DELETED) return;
        if (f.isPermanent()) return;
        Instant now = clock.instant();
        if (f.getExpiresAt().isAfter(now.plusSeconds(1))) {
            expiry().schedule(ExpiryScheduler.Kind.FILE, id, f.getExpiresAt());
            return;
        }
        if (enabled() && purge(f)) log.info("Deleted expired file {} from R2", id);
    }

    /**
     * Safety net (every app.expiry.sweep-interval, 1 minute by default; 10 minutes when Redis expiry is on): delete every
     * expired file on R2 (including abandoned uploads) and mark it DELETED. Catches what a missed Redis event left.
     */
    @Scheduled(fixedDelayString = "${app.expiry.sweep-interval:PT1M}", initialDelay = 30_000)
    public void sweep() {
        if (!enabled()) return;
        int deleted = 0;
        for (int round = 0; round < 50; round++) {
            List<StoredFile> batch = repo.findExpired(StoredFile.Status.DELETED, clock.instant(), PageRequest.of(0, 100));
            int before = deleted;
            for (StoredFile f : batch) if (purge(f)) deleted++;
            if (batch.size() < 100 || deleted == before) break;
        }
        if (deleted > 0) log.info("Deleted {} expired files from R2", deleted);
    }

    private boolean purge(StoredFile f) {
        try {
            if (f.getStatus() == StoredFile.Status.UPLOADING && f.getUploadId() != null) {
                r2.abortMultipartUpload(f.getObjectKey(), f.getUploadId());
            }
            r2.delete(f.getObjectKey());
            f.markDeleted(clock.instant());
            return true;
        } catch (R2Client.R2Exception e) {
            log.warn("Could not delete {} ({}) yet, will retry: {}", f.getId(), f.getObjectKey(), e.getMessage());
            return false;
        }
    }

    // ---------- checks ----------

    private Map<Integer, String> urlsFor(StoredFile f, List<Integer> parts) {
        Map<Integer, String> urls = new LinkedHashMap<>();
        for (int n : parts) urls.put(n, r2.presignUploadPart(f.getObjectKey(), f.getUploadId(), n, PART_URL_TTL));
        return urls;
    }

    private StoredFile owned(Caller c, UUID id) {
        StoredFile f = repo.findById(id).orElse(null);
        if (f == null || !f.getOwnerId().equals(c.id())) {
            throw new ApiException(HttpStatus.NOT_FOUND, "File not found.");
        }
        boolean console = f.getSourceFeature() == StoredFile.SourceFeature.MY_CONSOLE
                || (f.getSourceFeature() == null && (f.getObjectKey().startsWith("console/") || isConsoleName(f.getFileName())));
        if (console && !c.verified()) {
            throw new ApiException(HttpStatus.FORBIDDEN, "My Console requires a verified account.");
        }
        return f;
    }

    static boolean isConsoleName(String name) {
        return name != null && name.matches("hdn-console__(code|poll)__.*\\.txt");
    }

    /** 413 when size more bytes would go over the caller's quota (no limit for ADMIN). */
    public void checkQuota(Caller c, long size) {
        if (c.admin()) return;
        long used = repo.usedBytes(c.id(), StoredFile.Status.DELETED);
        long quota = cfg.quotaFor(c.verified());
        if (used + size > quota) {
            throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Storage quota exceeded: using "
                    + human(used) + " / " + human(quota) + ". Delete some files or wait for them to expire.");
        }
    }

    public void checkRetention(Long minutes) {
        long max = cfg.maxRetention().toMinutes();
        if (minutes == null || minutes < 1 || minutes > max) {
            throw bad("Retention must be between 1 minute and " + (max % 1440 == 0 ? (max / 1440) + " days" : max + " minutes") + ".");
        }
    }

    private void requireEnabled() {
        if (!enabled()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "R2 storage is not configured.");
    }

    private void safeDelete(String key) {
        try {
            r2.delete(key);
        } catch (R2Client.R2Exception e) {
            log.warn("Could not delete {}: {}", key, e.getMessage());
        }
    }

    /** Parts are at least 5 MiB (R2/S3); very large files get bigger parts to stay under 10,000 parts. Rounded up to MiB. */
    static long partSizeFor(long size, long preferred) {
        long mib = 1024L * 1024;
        long min = Math.max(5 * mib, preferred);
        long needed = (size + MAX_PARTS - 1) / MAX_PARTS;
        long part = Math.max(min, needed);
        return (part + mib - 1) / mib * mib;
    }

    static String cleanName(String name) {
        String s = name == null ? "" : name.replaceAll("[\\p{Cntrl}/\\\\]", "_").strip();
        if (s.isEmpty()) s = "file";
        return s.length() > 255 ? s.substring(0, 255) : s;
    }

    static String cleanType(String t) {
        return t != null && t.length() < 100 && t.matches("[\\w.+-]+/[\\w.+-]+") ? t : "application/octet-stream";
    }

    private String newToken() {
        byte[] b = new byte[32];
        random.nextBytes(b);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    static String human(long bytes) {
        double gb = bytes / (1024.0 * 1024 * 1024);
        if (gb >= 1) return String.format("%.1f GB", gb).replace('.', ',');
        return String.format("%.0f MB", bytes / (1024.0 * 1024)).replace('.', ',');
    }

    private static ApiException bad(String m) {
        return new ApiException(HttpStatus.BAD_REQUEST, m);
    }

    private static ApiException conflict(String m) {
        return new ApiException(HttpStatus.CONFLICT, m);
    }
}
