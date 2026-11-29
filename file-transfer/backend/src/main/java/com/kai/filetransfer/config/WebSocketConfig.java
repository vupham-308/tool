package com.kai.filetransfer.config;

import java.util.Map;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistration;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;
import org.springframework.web.socket.server.standard.ServletServerContainerFactoryBean;

import com.kai.filetransfer.controller.RelayHandler;

@Configuration
@EnableWebSocket
public class WebSocketConfig implements WebSocketConfigurer {

    /** Largest binary frame (client sends 64 KB + encryption header). */
    public static final int MAX_BINARY_FRAME = 256 * 1024;
    public static final int MAX_TEXT_FRAME = 64 * 1024;

    private final RelayHandler relayHandler;
    private final AppProperties props;

    public WebSocketConfig(RelayHandler relayHandler, AppProperties props) {
        this.relayHandler = relayHandler;
        this.props = props;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        WebSocketHandlerRegistration reg = registry.addHandler(relayHandler, "/ws")
                .addInterceptors(new ClientIpInterceptor());
        // By default Spring only accepts same-origin connections
        if (props.allowedOrigins() != null && !props.allowedOrigins().isEmpty()) {
            reg.setAllowedOriginPatterns(props.allowedOrigins().toArray(String[]::new));
        }
    }

    @Bean
    public ServletServerContainerFactoryBean createWebSocketContainer() {
        ServletServerContainerFactoryBean container = new ServletServerContainerFactoryBean();
        container.setMaxBinaryMessageBufferSize(MAX_BINARY_FRAME);
        container.setMaxTextMessageBufferSize(MAX_TEXT_FRAME);
        // Client pings every 25 seconds; close after 2 minutes of silence
        container.setMaxSessionIdleTimeout(120_000L);
        return container;
    }

    /** Stores the user's IP (from X-Forwarded-For behind nginx) for rate limiting. */
    static final class ClientIpInterceptor implements HandshakeInterceptor {
        @Override
        public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                       WebSocketHandler wsHandler, Map<String, Object> attributes) {
            String ip = request instanceof ServletServerHttpRequest servlet
                    ? servlet.getServletRequest().getRemoteAddr()
                    : request.getRemoteAddress() == null ? "?"
                    : request.getRemoteAddress().getAddress().getHostAddress();
            attributes.put(RelayHandler.ATTR_IP, ip);
            return true;
        }

        @Override
        public void afterHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                   WebSocketHandler wsHandler, Exception exception) {
        }
    }
}
