package com.kai.gateway.config;

import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.cloud.gateway.route.builder.RouteLocatorBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/**
 * Routing table: the gateway only receives API calls. The UI (home, /admin/, /answer-sheet/, /study-quiz/, /file-transfer/)
 * is static files from hub/frontend, served directly by nginx on the VPS, never through here.
 * <pre>
 *   /answer-sheet/api/**    -> answer-sheet (pdf-add-blank-space)  127.0.0.1:8020
 *   /study-quiz/api/**    -> study-quiz                        127.0.0.1:8010
 *   /user-service/**      -> user-service (sign-in, JWKS)      127.0.0.1:8002
 *   /file-transfer/api/**   -> file-transfer                     127.0.0.1:8030
 *   /file-transfer/ws       -> file-transfer (WebSocket)         127.0.0.1:8030
 * </pre>
 * The gateway strips the first prefix (e.g. /study-quiz/api/sets -> /api/sets) and forwards. WebSocket (Upgrade) is
 * switched to ws:// on the same address automatically. Any other path: 404 JSON.
 * <p>
 * Keeps the browser's Host header (the real domain) and the X-Forwarded-* headers set by nginx (the gateway's own
 * X-Forwarded filter is disabled in application.properties): services see the original domain + scheme, so the
 * same-origin (Origin) check of the File transfer WebSocket passes without listing ALLOWED_ORIGINS.
 */
@Configuration
public class RoutesConfig {

    @Bean
    public RouteLocator routes(RouteLocatorBuilder builder, AppProperties props) {
        AppProperties.Targets t = props.targets();
        return builder.routes()
                .route("answer-sheet", r -> r.path("/answer-sheet/api/**")
                        .filters(f -> f.stripPrefix(1).preserveHostHeader()).uri(t.answerSheet()))
                .route("study-quiz", r -> r.path("/study-quiz/api/**")
                        .filters(f -> f.stripPrefix(1).preserveHostHeader()).uri(t.studyQuizApi()))
                .route("user-service", r -> r.path("/user-service/**")
                        .filters(f -> f.stripPrefix(1).preserveHostHeader()).uri(t.userService()))
                .route("file-transfer", r -> r.path("/file-transfer/api/**", "/file-transfer/ws")
                        .filters(f -> f.stripPrefix(1).preserveHostHeader()).uri(t.fileTransfer()))
                .build();
    }
}
