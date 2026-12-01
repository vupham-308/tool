package com.kai.flashcard.service;

import java.time.Duration;

import org.springframework.http.HttpStatus;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;
import org.springframework.stereotype.Component;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import com.kai.flashcard.config.AppProperties;
import com.kai.flashcard.exception.ApiException;

/**
 * Asks user-service whether an email belongs to an account (GET /api/users/exists), so a set / group is only shared
 * with people who can sign in. The call carries the caller's own access token. user-service's address comes from
 * app.auth.jwks-url (same server, without "/.well-known/jwks.json").
 */
@Component
public class UserDirectory {

    private final RestClient http;

    public UserDirectory(AppProperties props) {
        String base = props.auth().jwksUrl().replaceFirst("/\\.well-known/jwks\\.json/?$", "");
        SimpleClientHttpRequestFactory f = new SimpleClientHttpRequestFactory();
        f.setConnectTimeout(Duration.ofSeconds(3));
        f.setReadTimeout(Duration.ofSeconds(5));
        this.http = RestClient.builder().baseUrl(base).requestFactory(f).build();
    }

    /** Throws 400 when no account has this email, 503 when user-service cannot be reached. */
    public void requireAccount(String email) {
        if (!exists(email)) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "No account uses this email. Ask the admin to create the account first.");
        }
    }

    public boolean exists(String email) {
        try {
            http.get()
                    .uri(u -> u.path("/api/users/exists").queryParam("email", email).build())
                    .headers(h -> h.setBearerAuth(token()))
                    .retrieve()
                    .toBodilessEntity();
            return true;
        } catch (HttpClientErrorException.NotFound e) {
            return false;
        } catch (RestClientException e) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Could not check the account right now. Please try again later.");
        }
    }

    private static String token() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a instanceof JwtAuthenticationToken j) return j.getToken().getTokenValue();
        throw new ApiException(HttpStatus.UNAUTHORIZED, "Not signed in.");
    }
}
