package com.kai.japanese.storage;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;

import com.kai.japanese.config.AppProperties;
import com.kai.japanese.exception.ApiException;

@Component
public class LessonObjects {
    public static final int MAX_BYTES = 2 * 1024 * 1024;
    private static final Duration TIMEOUT = Duration.ofSeconds(15);

    public record Snapshot(byte[] body, String version) {}

    private final R2Presigner r2;
    private final Clock clock;
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();

    public LessonObjects(AppProperties props, Clock clock) {
        var s = props.storage();
        r2 = s.enabled() ? new R2Presigner(s.endpointUrl(), s.bucket().strip(),
                s.accessKeyId().strip(), s.secretAccessKey().strip()) : null;
        this.clock = clock;
    }

    public Snapshot read(String key) {
        requireStorage();
        var request = HttpRequest.newBuilder(URI.create(r2.presignGet(key, 60, clock.instant())))
                .timeout(TIMEOUT).GET().build();
        var response = send(request, HttpResponse.BodyHandlers.ofInputStream());
        try (InputStream stream = response.body()) {
            if (response.statusCode() == 404) throw new ApiException(HttpStatus.NOT_FOUND, "Không tìm thấy dữ liệu bài trên R2.");
            if (response.statusCode() != 200) throw unavailable();
            String version = response.headers().firstValue("ETag").orElseThrow(LessonObjects::unavailable);
            byte[] body = stream.readNBytes(MAX_BYTES + 1);
            if (body.length > MAX_BYTES) throw new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, "JSON bài học quá lớn.");
            return new Snapshot(body, version);
        } catch (IOException e) {
            throw unavailable();
        }
    }

    public void write(String key, String version, byte[] body) {
        requireStorage();
        var request = HttpRequest.newBuilder(URI.create(r2.presignPut(key, 60, clock.instant())))
                .timeout(TIMEOUT)
                .header("If-Match", version)
                .header("Content-Type", "application/json")
                .header("Cache-Control", "private, no-cache")
                .PUT(HttpRequest.BodyPublishers.ofByteArray(body)).build();
        int status = send(request, HttpResponse.BodyHandlers.discarding()).statusCode();
        if (status == 412) throw conflict();
        if (status == 401 || status == 403) {
            throw new ApiException(HttpStatus.BAD_GATEWAY, "Khóa R2 của dịch vụ cần quyền ghi để lưu bài.");
        }
        if (status != 200) throw unavailable();
    }

    public static ApiException conflict() {
        return new ApiException(HttpStatus.CONFLICT, "Bài đã thay đổi. Hãy chép lại phần đang sửa rồi mở trình sửa để tải bản mới.");
    }

    private void requireStorage() {
        if (r2 == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Chưa cấu hình kho dữ liệu R2.");
    }

    private static ApiException unavailable() {
        return new ApiException(HttpStatus.BAD_GATEWAY, "Không truy cập được kho dữ liệu bài học.");
    }

    private <T> HttpResponse<T> send(HttpRequest req, HttpResponse.BodyHandler<T> handler) {
        try {
            return http.send(req, handler);
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (IOException e) {
            throw unavailable();
        }
    }
}
