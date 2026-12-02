package com.kai.users.service;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;

import com.kai.users.config.AppProperties;
import com.kai.users.model.Role;
import com.kai.users.model.User;
import com.sun.net.httpserver.HttpServer;

/** The welcome e-mail goes to mail-service with this service's key, the welcome template and the plain-text password. */
class MailNotifierTest {

    private HttpServer server;

    @AfterEach
    void stop() {
        if (server != null) server.stop(0);
    }

    private static AppProperties props(String url, String key) {
        return new AppProperties(null, null, null, null, List.of(), 10, Duration.ofMinutes(15),
                new AppProperties.Mail(url, key, "https://kaidz.xyz/"));
    }

    @Test
    void welcomeIsSentToMailService() throws Exception {
        BlockingQueue<String[]> got = new ArrayBlockingQueue<>(1);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/api/mail/send", ex -> {
            String body = new String(ex.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            got.add(new String[] {ex.getRequestHeaders().getFirst("X-Api-Key"), body});
            byte[] out = "{\"status\":\"SENT\"}".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, out.length);
            ex.getResponseBody().write(out);
            ex.close();
        });
        server.start();

        MailNotifier n = new MailNotifier(props("http://127.0.0.1:" + server.getAddress().getPort(), "user-service-key-1234567890"));
        User u = new User("an@example.com", "Nguyễn Văn An", "hash", Role.USER);
        assertThat(n.welcome(u, "Mk-9x&q")).isEqualTo(MailNotifier.Result.QUEUED);

        String[] req = got.poll(10, TimeUnit.SECONDS);
        assertThat(req).isNotNull();
        assertThat(req[0]).isEqualTo("user-service-key-1234567890");
        assertThat(req[1]).contains("\"template\":\"welcome\"").contains("\"password\":\"Mk-9x&q\"")
                .contains("\"email\":\"an@example.com\"").contains("\"loginUrl\":\"https://kaidz.xyz/\"")
                .contains("\"idempotencyKey\":\"welcome-" + u.getId() + "\"");
    }

    @Test
    void noKeyMeansNoEmail() {
        MailNotifier n = new MailNotifier(props("http://mail-service:8080", ""));
        assertThat(n.welcome(new User("a@b.vn", "A", "h", Role.USER), "x")).isEqualTo(MailNotifier.Result.DISABLED);
    }
}
