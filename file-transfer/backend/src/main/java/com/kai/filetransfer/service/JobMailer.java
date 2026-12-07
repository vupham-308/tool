package com.kai.filetransfer.service;

import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.model.PdfJob;

import jakarta.annotation.PreDestroy;

/**
 * E-mails through mail-service (internal API, X-Api-Key), only when a background job fails: a finished job shows up in
 * "My file" on its own. Fire-and-forget on a background thread: a mail error is only logged.
 */
@Component
public class JobMailer {

    private static final Logger log = LoggerFactory.getLogger(JobMailer.class);

    private final AppProperties.Mail cfg;
    private final RestClient http;
    private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();

    public JobMailer(AppProperties props) {
        this.cfg = props.mail();
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(5));
        f.setReadTimeout(Duration.ofSeconds(60));   // mail-service may retry Brevo a few times
        this.http = cfg != null && cfg.enabled()
                ? RestClient.builder().baseUrl(cfg.url()).defaultHeader("X-Api-Key", cfg.apiKey()).requestFactory(f).build()
                : null;
        if (http == null) log.info("MAIL_API_KEY not set: no e-mail when a background job fails");
    }

    public void jobFailed(PdfJob j) {
        if (http == null || j.getOwnerEmail() == null || j.getOwnerEmail().isBlank()) return;
        Map<String, Object> params = new LinkedHashMap<>();
        params.put("title", "Xử lý file không thành công");
        params.put("message", "Công cụ “" + j.getToolName() + "” chưa làm xong file “" + j.getFileName() + "”.\n\n"
                + "Lý do: " + j.getError() + "\n\n"
                + "File bạn gửi lên không được giữ lại. Mở Edit file để chạy lại.");
        String app = cfg.appUrl() == null ? "" : cfg.appUrl().replaceAll("/+$", "");
        if (app.matches("https?://.+")) {
            params.put("actionUrl", app + "/pdf-tools/");
            params.put("actionText", "Mở Edit file");
        }
        Map<String, Object> body = Map.of(
                "to", List.of(Map.of("email", j.getOwnerEmail())),
                "template", "generic",
                "subject", "Lỗi xử lý file: " + j.getFileName(),
                "params", params,
                "tags", List.of("pdf-job-failed"),
                "idempotencyKey", "pdf-job-failed-" + j.getId());
        pool.submit(() -> {
            try {
                http.post().uri("/api/mail/send").contentType(MediaType.APPLICATION_JSON).body(body).retrieve().toBodilessEntity();
                log.info("Sent job-failed e-mail for job {}", j.getId());
            } catch (Exception e) {
                log.warn("Could not send the job-failed e-mail for job {}: {}", j.getId(), e.getMessage());
            }
        });
    }

    @PreDestroy
    void stop() {
        pool.shutdown();
    }
}
