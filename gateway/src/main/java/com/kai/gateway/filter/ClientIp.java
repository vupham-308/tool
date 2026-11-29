package com.kai.gateway.filter;

import java.net.InetSocketAddress;

import org.springframework.http.server.reactive.ServerHttpRequest;

/**
 * The user's real IP. The gateway sits behind nginx on the same VPS (connections from 127.0.0.1), so the
 * X-Real-IP / X-Forwarded-For headers are only trusted for local connections; otherwise the connection address is used.
 */
final class ClientIp {

    private ClientIp() {
    }

    static String of(ServerHttpRequest request) {
        InetSocketAddress remote = request.getRemoteAddress();
        String remoteIp = remote == null || remote.getAddress() == null ? "unknown" : remote.getAddress().getHostAddress();
        if (remote != null && remote.getAddress() != null && remote.getAddress().isLoopbackAddress()) {
            String real = request.getHeaders().getFirst("X-Real-IP");
            if (real != null && !real.isBlank()) return real.strip();
            String forwarded = request.getHeaders().getFirst("X-Forwarded-For");
            if (forwarded != null && !forwarded.isBlank()) return forwarded.split(",")[0].strip();
        }
        return remoteIp;
    }
}
