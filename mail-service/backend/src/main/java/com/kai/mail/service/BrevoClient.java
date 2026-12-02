package com.kai.mail.service;

import java.time.Duration;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpStatusCodeException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;

import com.kai.mail.config.AppProperties;
import com.kai.mail.exception.ApiException;

/**
 * Brevo transactional e-mail API: POST {base}/smtp/email with the "api-key" header.
 * Retries up to 3 times (0.5 s, 1.5 s apart) on 429 / 5xx / network errors; other errors are reported at once.
 */
@Component
public class BrevoClient {

    private static final Logger log = LoggerFactory.getLogger(BrevoClient.class);
    private static final long[] BACKOFF_MS = {500, 1500};

    private final RestClient http;
    private final String apiKey;

    public BrevoClient(AppProperties props) {
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(5));
        f.setReadTimeout(Duration.ofSeconds(20));
        this.http = RestClient.builder().baseUrl(props.brevo().baseUrl()).requestFactory(f).build();
        this.apiKey = props.brevo().apiKey();
    }

    /** Sends one e-mail (Brevo payload). Returns Brevo's messageId. */
    @SuppressWarnings("unchecked")
    public String send(Map<String, Object> payload) {
        for (int attempt = 0; ; attempt++) {
            try {
                Map<String, Object> res = http.post().uri("/smtp/email")
                        .header("api-key", apiKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .accept(MediaType.APPLICATION_JSON)
                        .body(payload)
                        .retrieve()
                        .body(Map.class);
                Object id = res == null ? null : res.get("messageId");
                return id == null ? null : String.valueOf(id);
            } catch (HttpStatusCodeException e) {
                int code = e.getStatusCode().value();
                boolean retry = code == 429 || code >= 500;
                if (retry && attempt < BACKOFF_MS.length) { pause(attempt); continue; }
                log.warn("Brevo refused the e-mail: {} {}", code, e.getResponseBodyAsString());
                if (code == 401 || code == 403) {
                    throw new ApiException(HttpStatus.BAD_GATEWAY, "The mail provider refused the API key (check BREVO_API_KEY).");
                }
                if (code == 400) {
                    throw new ApiException(HttpStatus.BAD_REQUEST, "The mail provider refused the e-mail: " + brevoMessage(e));
                }
                throw new ApiException(HttpStatus.BAD_GATEWAY, "The mail provider is not available (" + code + "). Try again later.");
            } catch (ResourceAccessException e) {
                if (attempt < BACKOFF_MS.length) { pause(attempt); continue; }
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Could not reach the mail provider. Try again later.");
            }
        }
    }

    private static String brevoMessage(HttpStatusCodeException e) {
        String body = e.getResponseBodyAsString();
        int i = body.indexOf("\"message\":\"");
        if (i < 0) return "bad request";
        int j = body.indexOf('"', i + 11);
        return j < 0 ? "bad request" : body.substring(i + 11, j);
    }

    private static void pause(int attempt) {
        try {
            Thread.sleep(BACKOFF_MS[attempt]);
        } catch (InterruptedException ie) {
            Thread.currentThread().interrupt();
        }
    }
}
