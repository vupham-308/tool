package com.kai.filetransfer.service;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.EnumSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.PdfJob;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.PdfJobRepository;
import com.kai.filetransfer.util.UuidV8;

import jakarta.annotation.PreDestroy;

/**
 * Background jobs of Edit file for VERIFIED_USER / ADMIN: the page sends the same multipart form it would send to
 * Stirling-PDF; it is kept in a temporary file, a worker sends it to Stirling (no time limit from the browser or nginx),
 * and the result is stored in the owner's "My file" for the retention they picked. The user may close the tab
 * meanwhile. A failure is shown in "My file" and e-mailed (JobMailer); a success sends nothing.
 *
 * <p>Few workers on purpose (Stirling is memory hungry): the rest wait in line, with limits per user and in all.
 * Temporary files are deleted as soon as a job ends; jobs cut off by a restart are marked failed at start-up.</p>
 */
@Service
public class JobService {

    private static final Logger log = LoggerFactory.getLogger(JobService.class);
    private static final EnumSet<PdfJob.Status> ACTIVE = EnumSet.of(PdfJob.Status.QUEUED, PdfJob.Status.RUNNING);
    private static final EnumSet<PdfJob.Status> FINISHED = EnumSet.of(PdfJob.Status.DONE, PdfJob.Status.FAILED);

    /**
     * Stirling endpoints a job may call: the same list as the gateway's RoutesConfig.PDF_TOOLS (keep in sync with
     * hub/frontend/src/pdf-tools/tools.js).
     */
    static final Set<String> TOOLS = Set.of(
            "misc/compress-pdf", "convert/pdf/img", "convert/img/pdf",
            "security/add-password", "security/remove-password", "security/add-watermark", "misc/ocr-pdf",
            "convert/pdf/word", "convert/pdf/xlsx", "convert/pdf/csv", "convert/pdf/presentation", "convert/pdf/text",
            "convert/pdf/markdown", "convert/pdf/html", "convert/pdf/xml", "convert/pdf/pdfa", "convert/pdf/epub",
            "convert/file/pdf", "convert/html/pdf", "convert/markdown/pdf", "convert/eml/pdf", "convert/ebook/pdf",
            "convert/svg/pdf",
            "misc/auto-rotate-pdf", "general/edit-table-of-contents",
            "security/auto-redact", "security/sanitize-pdf", "security/cert-sign",
            "security/remove-cert-sign", "security/validate-signature", "security/get-info-on-pdf",
            "misc/update-metadata", "misc/flatten", "misc/repair", "misc/extract-images", "misc/extract-image-scans",
            "general/remove-image-pdf", "misc/replace-invert-pdf", "misc/scanner-effect", "misc/add-attachments",
            "misc/extract-attachments", "misc/show-javascript", "misc/decompress-pdf");

    /** Extension of the result from its content type (as the page does for a direct run). */
    private static final Map<String, String> EXT = Map.ofEntries(
            Map.entry("application/pdf", "pdf"), Map.entry("application/json", "json"), Map.entry("application/zip", "zip"),
            Map.entry("application/x-zip-compressed", "zip"), Map.entry("image/png", "png"), Map.entry("image/jpeg", "jpg"),
            Map.entry("image/gif", "gif"), Map.entry("image/webp", "webp"), Map.entry("image/tiff", "tiff"),
            Map.entry("text/plain", "txt"), Map.entry("text/markdown", "md"), Map.entry("text/html", "html"),
            Map.entry("text/csv", "csv"), Map.entry("application/xml", "xml"), Map.entry("text/xml", "xml"),
            Map.entry("text/javascript", "js"), Map.entry("application/javascript", "js"),
            Map.entry("application/epub+zip", "epub"), Map.entry("application/vnd.amazon.ebook", "azw3"),
            Map.entry("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"),
            Map.entry("application/vnd.openxmlformats-officedocument.wordprocessingml.document", "docx"),
            Map.entry("application/vnd.openxmlformats-officedocument.presentationml.presentation", "pptx"));
    private static final Pattern FILENAME = Pattern.compile("filename\\*?=(?:UTF-8'')?\"?([^\";]+)\"?", Pattern.CASE_INSENSITIVE);
    private static final Pattern FORM = Pattern.compile("multipart/form-data;\\s*boundary=[\\w'()+,./:=?-]{1,70}", Pattern.CASE_INSENSITIVE);

    private final PdfJobRepository jobs;
    private final FileService files;
    private final JobMailer mailer;
    private final AppProperties.Jobs cfg;
    private final Clock clock;
    private final HttpClient http;
    private final ExecutorService pool;
    private final Path dir;

    @Autowired
    public JobService(PdfJobRepository jobs, FileService files, JobMailer mailer, AppProperties props) {
        this(jobs, files, mailer, props.jobs(), Clock.systemUTC());
    }

    JobService(PdfJobRepository jobs, FileService files, JobMailer mailer, AppProperties.Jobs cfg, Clock clock) {
        this.jobs = jobs;
        this.files = files;
        this.mailer = mailer;
        this.cfg = cfg;
        this.clock = clock;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).version(HttpClient.Version.HTTP_1_1).build();
        int workers = Math.max(1, cfg == null ? 1 : cfg.workers());
        this.pool = new ThreadPoolExecutor(workers, workers, 0, TimeUnit.MILLISECONDS, new LinkedBlockingQueue<>(),
                r -> { Thread t = new Thread(r, "pdf-job"); t.setDaemon(true); return t; });
        String d = cfg == null || cfg.dir() == null || cfg.dir().isBlank()
                ? System.getProperty("java.io.tmpdir") + "/pdf-jobs" : cfg.dir();
        this.dir = Path.of(d);
    }

    public boolean enabled() {
        return cfg != null && cfg.enabled() && files.enabled();
    }

    // ---------- API ----------

    /**
     * Queues a job. form: the multipart body for Stirling as the page built it; formType: its Content-Type (with the
     * boundary). name: result file name without extension.
     */
    public PdfJob submit(FileService.Caller c, String path, String tool, String name, Long retentionMinutes,
                         String formType, InputStream form) throws IOException {
        if (!enabled()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Background jobs are not enabled on this server.");
        if (path == null || !TOOLS.contains(path)) throw bad("Unknown tool.");
        if (formType == null || !FORM.matcher(formType).matches()) throw bad("Send the tool's form as multipart/form-data.");
        files.checkRetention(retentionMinutes);
        if (jobs.countByOwnerIdAndStatusIn(c.id(), ACTIVE) >= cfg.perUser()) {
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "You already have " + cfg.perUser()
                    + " files being processed. Wait for one to finish.");
        }
        if (jobs.countByStatusIn(ACTIVE) >= cfg.maxQueue()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "The server is busy, try again in a few minutes.");
        }
        Files.createDirectories(dir);
        UUID id = UuidV8.next();
        Path input = in(id);
        long size;
        try {
            size = copyLimited(form, input, cfg.maxInput().toBytes());
        } catch (IOException | RuntimeException e) {
            Files.deleteIfExists(input);
            throw e;
        }
        // Already over the quota: refuse now (the result's real size is checked when it is stored)
        try {
            files.checkQuota(c, 0);
        } catch (ApiException e) {
            Files.deleteIfExists(input);
            throw e;
        }
        String label = tool == null || tool.isBlank() ? path : tool.strip();
        PdfJob job = jobs.save(new PdfJob(id, c.id(), c.email(), c.admin(), path, label.length() > 100 ? label.substring(0, 100) : label,
                FileService.cleanName(name), formType, size, retentionMinutes, clock.instant()));
        pool.submit(() -> run(id));
        log.info("Queued job {} ({}, {} bytes) for user {}", id, path, size, c.id());
        return job;
    }

    public List<PdfJob> mine(FileService.Caller c) {
        return jobs.findTop50ByOwnerIdAndDismissedFalseAndCreatedAtAfterOrderByCreatedAtDesc(c.id(),
                clock.instant().minus(keep()));
    }

    public PdfJob get(FileService.Caller c, UUID id) {
        return owned(c, id);
    }

    /** Jobs waiting before this one, for QUEUED jobs; null otherwise. */
    public Long waiting(PdfJob j) {
        return j.getStatus() == PdfJob.Status.QUEUED ? jobs.countQueuedBefore(PdfJob.Status.QUEUED, j.getCreatedAt()) : null;
    }

    /**
     * Hides a job from the list. A waiting job is cancelled; a running one finishes on Stirling but its result is thrown
     * away (no e-mail either).
     */
    public void dismiss(FileService.Caller c, UUID id) {
        PdfJob j = owned(c, id);
        j.dismiss();
        if (j.getStatus() == PdfJob.Status.QUEUED) j.fail("Đã huỷ.", clock.instant());
        jobs.save(j);
    }

    // ---------- worker ----------

    void run(UUID id) {
        PdfJob job = jobs.findById(id).orElse(null);
        if (job == null || job.getStatus() != PdfJob.Status.QUEUED) {
            deleteQuietly(in(id));
            return;
        }
        job.start(clock.instant());
        job = jobs.save(job);
        Path input = in(id);
        Path output = dir.resolve(id + ".out");
        try {
            HttpRequest req = HttpRequest.newBuilder(URI.create(cfg.stirlingUrl().replaceAll("/+$", "") + "/api/v1/" + job.getToolPath()))
                    .timeout(cfg.timeout())
                    .header("Content-Type", job.getFormType())
                    .POST(HttpRequest.BodyPublishers.ofFile(input))
                    .build();
            HttpResponse<Path> r = http.send(req, HttpResponse.BodyHandlers.ofFile(output));
            Files.deleteIfExists(input);
            int s = r.statusCode();
            if (s == 204 || (s / 100 == 2 && Files.size(output) == 0)) throw new JobFailure("Không có gì để xuất từ file này.");
            if (s == 413) throw new JobFailure("File quá lớn so với giới hạn của máy xử lý.");
            if (s / 100 != 2) throw new JobFailure("Máy xử lý không làm được file này (mã " + s + "). Kiểm tra file và các tuỳ chọn rồi thử lại.");
            String type = r.headers().firstValue("content-type").orElse("application/octet-stream").split(";")[0].strip().toLowerCase(Locale.ROOT);
            String ext = extension(type, r.headers().firstValue("content-disposition").orElse(null));
            if (jobs.findById(id).map(PdfJob::isDismissed).orElse(true)) {
                finish(id, j -> j.fail("Đã huỷ.", clock.instant()));
                return;
            }
            FileService.Caller owner = new FileService.Caller(job.getOwnerId(), job.getOwnerEmail(), job.isOwnerAdmin());
            StoredFile f = files.storeResult(owner, job.getFileName() + "." + ext, type, output, job.getRetentionMinutes());
            finish(id, j -> j.done(f.getId(), clock.instant()));
            log.info("Job {} done: file {} ({} bytes)", id, f.getId(), f.getSizeBytes());
        } catch (JobFailure e) {
            failed(id, e.getMessage());
        } catch (HttpTimeoutException e) {
            failed(id, "Xử lý quá lâu (quá " + human(cfg.timeout()) + "). Thử với file nhỏ hơn hoặc ít trang hơn.");
        } catch (ApiException e) {
            failed(id, e.getStatus() == HttpStatus.PAYLOAD_TOO_LARGE
                    ? "Kết quả vượt hạn mức lưu trữ của bạn. Xoá bớt file trong File của tôi rồi chạy lại."
                    : "Không lưu được kết quả vào File của tôi: " + e.getMessage());
        } catch (IOException e) {
            log.warn("Job {}: could not reach Stirling-PDF: {}", id, e.toString());
            failed(id, "Không kết nối được máy xử lý PDF. Thử lại sau ít phút.");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            failed(id, "Máy chủ dừng khi đang xử lý. Hãy chạy lại.");
        } catch (RuntimeException e) {
            log.warn("Job {} failed", id, e);
            failed(id, "Lỗi khi lưu kết quả. Thử lại sau ít phút.");
        } finally {
            deleteQuietly(input);
            deleteQuietly(output);
        }
    }

    private void failed(UUID id, String message) {
        PdfJob j = finish(id, x -> x.fail(message, clock.instant()));
        if (j != null && !j.isDismissed()) mailer.jobFailed(j);
        log.info("Job {} failed: {}", id, message);
    }

    /** Applies a change to the latest copy of the job (the user may have dismissed it meanwhile). */
    private PdfJob finish(UUID id, java.util.function.Consumer<PdfJob> change) {
        PdfJob j = jobs.findById(id).orElse(null);
        if (j == null) return null;
        change.accept(j);
        return jobs.save(j);
    }

    // ---------- start-up and clean-up ----------

    /** Jobs cut off by a restart (their temporary files may be gone): marked failed, the owner is told. */
    @EventListener(ApplicationReadyEvent.class)
    public void recover() {
        for (PdfJob j : jobs.findByStatusIn(ACTIVE)) {
            j.fail("Máy chủ khởi động lại khi đang xử lý. Hãy chạy lại.", clock.instant());
            jobs.save(j);
            if (!j.isDismissed()) mailer.jobFailed(j);
        }
        try (var list = Files.list(dir)) {
            list.forEach(JobService::deleteQuietly);
        } catch (IOException e) {
            // no folder yet
        }
    }

    /** Finished jobs older than app.jobs.keep (7 days) are removed. */
    @Scheduled(fixedDelay = 3_600_000, initialDelay = 300_000)
    @Transactional
    public void cleanUp() {
        int n = jobs.deleteFinishedBefore(clock.instant().minus(keep()), FINISHED);
        if (n > 0) log.info("Removed {} old background jobs", n);
    }

    @PreDestroy
    void stop() {
        pool.shutdownNow();
    }

    // ---------- helpers ----------

    private PdfJob owned(FileService.Caller c, UUID id) {
        PdfJob j = jobs.findById(id).orElse(null);
        if (j == null || !j.getOwnerId().equals(c.id())) throw new ApiException(HttpStatus.NOT_FOUND, "Job not found.");
        return j;
    }

    private Path in(UUID id) {
        return dir.resolve(id + ".in");
    }

    private Duration keep() {
        return cfg.keep() == null ? Duration.ofDays(7) : cfg.keep();
    }

    /** Copies at most max bytes; 413 when there is more. */
    static long copyLimited(InputStream in, Path to, long max) throws IOException {
        long total = 0;
        byte[] buf = new byte[64 * 1024];
        try (OutputStream out = Files.newOutputStream(to)) {
            int n;
            while ((n = in.read(buf)) > 0) {
                total += n;
                if (total > max) {
                    throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "Files too large for a background job (max "
                            + FileService.human(max) + ").");
                }
                out.write(buf, 0, n);
            }
        }
        if (total == 0) throw bad("No files sent.");
        return total;
    }

    static String extension(String type, String disposition) {
        String e = EXT.get(type);
        if (e != null) return e;
        if (disposition != null) {
            Matcher m = FILENAME.matcher(disposition);
            String last = null;
            while (m.find()) last = m.group(1);
            if (last != null) {
                Matcher x = Pattern.compile("\\.([A-Za-z0-9]{1,5})$").matcher(last.strip());
                if (x.find()) return x.group(1).toLowerCase(Locale.ROOT);
            }
        }
        return "bin";
    }

    private static String human(Duration d) {
        return d.toMinutes() >= 60 ? (d.toMinutes() / 60) + " giờ" : Math.max(1, d.toMinutes()) + " phút";
    }

    private static void deleteQuietly(Path p) {
        try {
            Files.deleteIfExists(p);
        } catch (IOException e) {
            log.warn("Could not delete {}: {}", p, e.getMessage());
        }
    }

    private static ApiException bad(String m) {
        return new ApiException(HttpStatus.BAD_REQUEST, m);
    }

    /** A job ends with this message for the user. */
    static final class JobFailure extends RuntimeException {
        JobFailure(String message) {
            super(message);
        }
    }
}
