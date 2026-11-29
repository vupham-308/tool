package com.kai.gateway.exception;

import java.net.ConnectException;
import java.util.concurrent.TimeoutException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.web.reactive.error.ErrorWebExceptionHandler;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.server.ServerWebExchange;

import reactor.core.publisher.Mono;

/**
 * Every gateway error is returned as JSON {"message"}: no service for the path (404), service down / unreachable
 * (503), service too slow to answer (504), anything else (500).
 */
@Component
@Order(-2)
public class GatewayErrorHandler implements ErrorWebExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GatewayErrorHandler.class);

    @Override
    public Mono<Void> handle(ServerWebExchange exchange, Throwable ex) {
        if (exchange.getResponse().isCommitted()) return Mono.error(ex);

        if (causedBy(ex, ConnectException.class) || causedBy(ex, io.netty.channel.ConnectTimeoutException.class)) {
            log.warn("Khong ket noi duoc service cho {}: {}", exchange.getRequest().getPath(), rootMessage(ex));
            return JsonResponses.write(exchange.getResponse(), HttpStatus.SERVICE_UNAVAILABLE,
                    "The service is temporarily unavailable. Please try again shortly.");
        }
        if (causedBy(ex, TimeoutException.class)) {
            return JsonResponses.write(exchange.getResponse(), HttpStatus.GATEWAY_TIMEOUT,
                    "The service took too long to respond.");
        }
        if (ex instanceof ResponseStatusException rse) {
            HttpStatusCode status = rse.getStatusCode();
            return JsonResponses.write(exchange.getResponse(), status, messageFor(status));
        }
        log.error("Loi khong mong doi o gateway cho {}", exchange.getRequest().getPath(), ex);
        return JsonResponses.write(exchange.getResponse(), HttpStatus.INTERNAL_SERVER_ERROR,
                "An unexpected gateway error occurred.");
    }

    private static String messageFor(HttpStatusCode status) {
        return switch (status.value()) {
            case 404 -> "Not found.";
            case 405 -> "Method not supported.";
            case 413 -> "The request is too large.";
            case 503 -> "The service is temporarily unavailable. Please try again shortly.";
            default -> status.is4xxClientError() ? "Invalid request." : "An unexpected gateway error occurred.";
        };
    }

    private static boolean causedBy(Throwable ex, Class<? extends Throwable> type) {
        for (Throwable t = ex; t != null; t = t.getCause()) {
            if (type.isInstance(t)) return true;
            if (t.getCause() == t) break;
        }
        return false;
    }

    private static String rootMessage(Throwable ex) {
        Throwable t = ex;
        while (t.getCause() != null && t.getCause() != t) t = t.getCause();
        return t.getClass().getSimpleName() + ": " + t.getMessage();
    }
}
