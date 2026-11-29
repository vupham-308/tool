package com.kai.gateway.support;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.nio.charset.StandardCharsets;

import com.sun.net.httpserver.HttpServer;

/** Fake service for tests: returns JSON telling which server received the call, the path, query and Authorization header. */
public final class StubService implements AutoCloseable {

    private final String name;
    private final HttpServer server;

    private StubService(String name) throws IOException {
        this.name = name;
        this.server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            String auth = ex.getRequestHeaders().getFirst("Authorization");
            String query = ex.getRequestURI().getRawQuery();
            String host = ex.getRequestHeaders().getFirst("Host");
            String proto = ex.getRequestHeaders().getFirst("X-Forwarded-Proto");
            String body = "{\"server\":\"" + this.name + "\",\"path\":\"" + ex.getRequestURI().getPath()
                    + "\",\"query\":\"" + (query == null ? "" : query) + "\",\"auth\":\"" + (auth == null ? "" : auth)
                    + "\",\"method\":\"" + ex.getRequestMethod() + "\",\"host\":\"" + (host == null ? "" : host)
                    + "\",\"proto\":\"" + (proto == null ? "" : proto) + "\"}";
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/json");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream out = ex.getResponseBody()) {
                out.write(bytes);
            }
        });
        server.start();
    }

    public static StubService start(String name) {
        try {
            return new StubService(name);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    /** An address nobody listens on (to test a service that is down). */
    public static String deadUrl() {
        try (ServerSocket s = new ServerSocket(0, 1, java.net.InetAddress.getLoopbackAddress())) {
            return "http://127.0.0.1:" + s.getLocalPort();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
