package com.kai.gateway.config;

import java.util.Arrays;

import org.springframework.cloud.gateway.route.RouteLocator;
import org.springframework.cloud.gateway.route.builder.RouteLocatorBuilder;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;

/**
 * Routing table: the gateway only receives API calls. The UI (home, /admin/, /answer-sheet/, /study-quiz/, /file-transfer/)
 * is static files from hub/frontend, served directly by nginx on the VPS, never through here.
 * <pre>
 *   /answer-sheet/api/**    -> answer-sheet (pdf-add-blank-space)  127.0.0.1:8020
 *   /study-quiz/api/**    -> study-quiz                        127.0.0.1:8010
 *   /user-service/**      -> user-service (sign-in, JWKS)      127.0.0.1:8002
 *   /file-transfer/api/**   -> file-transfer                     127.0.0.1:8030
 *   /file-transfer/ws       -> file-transfer (WebSocket)         127.0.0.1:8030
 *   /pdf-tools/api/v1/{tool} -> Stirling-PDF                      127.0.0.1:8050  (only the tools in PDF_TOOLS)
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

    /**
     * Stirling-PDF endpoints the /pdf-tools/ page may call (POST, multipart). Any other path of Stirling (its own UI,
     * settings, other tools) is not forwarded: 404. Keep in sync with hub/frontend/src/pdf-tools/tools.js.
     */
    static final String[] PDF_TOOLS = {
            // merge / split / remove / rotate pages: done in the browser ("Sửa PDF"), not forwarded
            "misc/compress-pdf", "convert/pdf/img", "convert/img/pdf",
            "security/add-password", "security/remove-password", "security/add-watermark", "misc/ocr-pdf",
            // from PDF
            "convert/pdf/word", "convert/pdf/xlsx", "convert/pdf/csv", "convert/pdf/presentation", "convert/pdf/text",
            "convert/pdf/markdown", "convert/pdf/html", "convert/pdf/xml", "convert/pdf/pdfa", "convert/pdf/epub",
            // to PDF
            "convert/file/pdf", "convert/html/pdf", "convert/markdown/pdf", "convert/eml/pdf", "convert/ebook/pdf",
            "convert/svg/pdf",
            // pages and layout (the other layout tools run in the browser)
            "misc/auto-rotate-pdf", "general/edit-table-of-contents",
            // security
            "security/auto-redact", "security/sanitize-pdf", "misc/add-stamp", "security/cert-sign",
            "security/remove-cert-sign", "security/validate-signature", "security/get-info-on-pdf",
            // utilities
            "misc/update-metadata", "misc/flatten", "misc/repair", "misc/extract-images", "misc/extract-image-scans",
            "general/remove-image-pdf", "misc/replace-invert-pdf", "misc/scanner-effect", "misc/add-attachments",
            "misc/extract-attachments", "misc/show-javascript", "misc/decompress-pdf",
    };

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
                // Stirling has its own sign-in turned off: the toolbox token and cookies are not its business
                .route("pdf-tools", r -> r.method(HttpMethod.POST)
                        .and().path(Arrays.stream(PDF_TOOLS).map(p -> "/pdf-tools/api/v1/" + p).toArray(String[]::new))
                        .filters(f -> f.stripPrefix(1).removeRequestHeader(HttpHeaders.AUTHORIZATION)
                                .removeRequestHeader(HttpHeaders.COOKIE))
                        .uri(t.pdfTools()))
                .build();
    }
}
