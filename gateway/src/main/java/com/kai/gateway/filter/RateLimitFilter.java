package com.kai.gateway.filter;

import java.time.Duration;
import java.util.concurrent.ConcurrentHashMap;

import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.cloud.gateway.filter.GlobalFilter;
import org.springframework.core.Ordered;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ServerWebExchange;

import com.kai.gateway.config.AppProperties;
import com.kai.gateway.exception.JsonResponses;

import reactor.core.publisher.Mono;

/**
 * Per-route request limit (token bucket, in memory): key = signed-in user (sub claim), signed-out requests
 * use the IP. Over the limit -> 429. Runs after the token check, so the user is known.
 * A single gateway keeps this in memory; running several gateways would need a shared store (e.g. Redis).
 */
@Component
public class RateLimitFilter implements GlobalFilter, Ordered {

    private static final long IDLE_NANOS = Duration.ofMinutes(10).toNanos();

    private final AppProperties.RateLimit cfg;
    private final ConcurrentHashMap<String, Bucket> buckets = new ConcurrentHashMap<>();

    public RateLimitFilter(AppProperties props) {
        this.cfg = props.rateLimit();
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE + 10;
    }

    @Override
    public Mono<Void> filter(ServerWebExchange exchange, GatewayFilterChain chain) {
        if (!cfg.enabled()) return chain.filter(exchange);
        return exchange.getPrincipal()
                .map(p -> "u:" + p.getName())
                .defaultIfEmpty("ip:" + ClientIp.of(exchange.getRequest()))
                .flatMap(key -> {
                    if (allow(key, System.nanoTime())) return chain.filter(exchange);
                    exchange.getResponse().getHeaders().set("Retry-After", "1");
                    return JsonResponses.write(exchange.getResponse(), HttpStatus.TOO_MANY_REQUESTS,
                            "Too many requests. Please slow down and try again in a moment.");
                });
    }

    boolean allow(String key, long now) {
        if (buckets.size() > cfg.maxKeys()) evictIdle(now);
        return buckets.computeIfAbsent(key, k -> new Bucket(cfg.capacity(), now)).tryTake(now, cfg);
    }

    private void evictIdle(long now) {
        buckets.entrySet().removeIf(e -> now - e.getValue().lastSeen() > IDLE_NANOS);
        if (buckets.size() > cfg.maxKeys()) buckets.clear();   // under attack from a huge number of IPs: start over
    }

    /** Token bucket: at most capacity requests, refilled refillPerSecond per second. */
    private static final class Bucket {
        private double tokens;
        private long last;

        Bucket(int capacity, long now) {
            this.tokens = capacity;
            this.last = now;
        }

        synchronized boolean tryTake(long now, AppProperties.RateLimit cfg) {
            tokens = Math.min(cfg.capacity(), tokens + (now - last) / 1e9 * cfg.refillPerSecond());
            last = now;
            if (tokens < 1) return false;
            tokens -= 1;
            return true;
        }

        synchronized long lastSeen() {
            return last;
        }
    }
}
