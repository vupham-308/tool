package com.kai.gateway.controller;

import java.lang.management.ManagementFactory;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientRequestException;

import com.kai.gateway.config.AppProperties;

import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * Admin status page: is every part of the toolbox running? (ADMIN only: /gateway/api/admin/** is covered by the
 * "/*&#47;api/admin/**" rule in SecurityConfig.)
 * <pre>
 * GET /gateway/api/admin/status
 *   { checkedAt, gateway: { startedAt, uptimeSeconds, heapUsed, heapMax },
 *     services: [{ id, name, kind: "http"|"tcp", up, ms, detail }] }
 * </pre>
 * All checks run at the same time, each with its own timeout. An HTTP service counts as running when it answers
 * anything below 500 (a 401 / 404 still proves the process is up); TCP = the port accepts a connection.
 * Nothing secret is returned (no addresses, only names).
 */
@RestController
public class StatusController {

    private record Check(String id, String name, String kind, String target) {
    }

    private final List<Check> checks = new ArrayList<>();
    private final Duration timeout;
    private final WebClient http = WebClient.builder().build();
    private final Instant startedAt = Instant.ofEpochMilli(ManagementFactory.getRuntimeMXBean().getStartTime());

    public StatusController(AppProperties props) {
        AppProperties.Targets t = props.targets();
        AppProperties.Health h = props.health();
        this.timeout = h != null && h.timeout() != null ? h.timeout() : Duration.ofSeconds(3);
        // Cheap public endpoints of each service
        checks.add(new Check("user-service", "Tài khoản (user-service)", "http", t.userService() + "/.well-known/jwks.json"));
        checks.add(new Check("study-quiz", "Thẻ ôn tập (study-quiz)", "http", t.studyQuizApi() + "/api/config"));
        checks.add(new Check("file-transfer", "Chuyển file (file-transfer)", "http", t.fileTransfer() + "/api/config"));
        checks.add(new Check("japanese", "Tiếng Nhật (japanese)", "http", t.japanese() + "/api/config"));
        checks.add(new Check("pdf-tools", "Edit file (Stirling-PDF)", "http", t.pdfTools() + "/api/v1/info/status"));
        if (h != null && notBlank(h.mailService())) {
            checks.add(new Check("mail-service", "Gửi mail (mail-service)", "http", h.mailService() + "/"));
        }
        if (h != null && notBlank(h.postgres())) {
            checks.add(new Check("postgres", "Cơ sở dữ liệu (Postgres)", "tcp", h.postgres()));
        }
    }

    @GetMapping("/gateway/api/admin/status")
    public Mono<Map<String, Object>> status() {
        return Flux.fromIterable(checks)
                .flatMapSequential(c -> "tcp".equals(c.kind()) ? tcp(c) : http(c))
                .collectList()
                .map(results -> {
                    Map<String, Object> out = new LinkedHashMap<>();
                    out.put("checkedAt", Instant.now().toString());
                    out.put("gateway", gateway());
                    out.put("services", results);
                    return out;
                });
    }

    private Mono<Map<String, Object>> http(Check c) {
        long t0 = System.nanoTime();
        return http.get().uri(c.target())
                .exchangeToMono(r -> r.releaseBody().thenReturn(r.statusCode().value()))
                .timeout(timeout)
                .map(code -> result(c, code < 500, t0, "HTTP " + code))
                .onErrorResume(e -> Mono.just(result(c, false, t0, reason(e))));
    }

    private Mono<Map<String, Object>> tcp(Check c) {
        long t0 = System.nanoTime();
        return Mono.fromCallable(() -> {
            int colon = c.target().lastIndexOf(':');
            try (Socket s = new Socket()) {
                s.connect(new InetSocketAddress(c.target().substring(0, colon), Integer.parseInt(c.target().substring(colon + 1))),
                        (int) timeout.toMillis());
            }
            return result(c, true, t0, "Cổng mở");
        }).subscribeOn(Schedulers.boundedElastic())
                .onErrorResume(e -> Mono.just(result(c, false, t0, reason(e))));
    }

    private static Map<String, Object> result(Check c, boolean up, long t0, String detail) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", c.id());
        m.put("name", c.name());
        m.put("kind", c.kind());
        m.put("up", up);
        m.put("ms", (System.nanoTime() - t0) / 1_000_000);
        m.put("detail", detail);
        return m;
    }

    /** Short reason in Vietnamese (no addresses or stack traces). */
    private static String reason(Throwable e) {
        if (e instanceof java.util.concurrent.TimeoutException || e instanceof java.net.SocketTimeoutException) {
            return "Quá thời gian chờ";
        }
        Throwable root = e instanceof WebClientRequestException && e.getCause() != null ? e.getCause() : e;
        if (root instanceof java.net.ConnectException || String.valueOf(root.getMessage()).contains("Connection refused")) {
            return "Không kết nối được (service đã dừng?)";
        }
        return "Lỗi: " + root.getClass().getSimpleName();
    }

    private Map<String, Object> gateway() {
        Runtime rt = Runtime.getRuntime();
        Map<String, Object> g = new LinkedHashMap<>();
        g.put("startedAt", startedAt.toString());
        g.put("uptimeSeconds", Duration.between(startedAt, Instant.now()).toSeconds());
        g.put("heapUsed", rt.totalMemory() - rt.freeMemory());
        g.put("heapMax", rt.maxMemory());
        return g;
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }
}
