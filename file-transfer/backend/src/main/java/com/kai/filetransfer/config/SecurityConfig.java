package com.kai.filetransfer.config;

import java.io.IOException;
import java.util.Map;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.MediaType;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;

import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.servlet.http.HttpServletResponse;

/**
 * P2P transfer needs no sign-in. Only R2 storage (/api/files/**, /api/notes/**, /api/jobs/**) requires a user-service access token
 * with role VERIFIED_USER or ADMIN. Share download links (/api/files/s/**) are public.
 * Tokens are verified with public keys from user-service's JWKS (cached, not fetched on every request).
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    @Bean
    public JwtDecoder jwtDecoder(AppProperties props) {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withJwkSetUri(props.auth().jwksUrl()).build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(props.auth().issuer()));
        return decoder;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, ObjectMapper json) throws Exception {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName("role");
        roles.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);

        AuthenticationEntryPoint unauthorized = (req, res, ex) ->
                write(res, json, 401, "Please sign in with a verified account (your session may have expired).");
        AccessDeniedHandler forbidden = (req, res, ex) ->
                write(res, json, 403, "Only verified accounts (VERIFIED_USER) can use storage.");

        http.csrf(c -> c.disable())
                .httpBasic(b -> b.disable())
                .formLogin(f -> f.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers("/api/admin", "/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/files/s/**").permitAll()
                        .requestMatchers("/api/files", "/api/files/**").hasAnyRole("VERIFIED_USER", "ADMIN")
                        // "My file" text notes: verified accounts only, like the R2 files
                        .requestMatchers("/api/notes", "/api/notes/**").hasAnyRole("VERIFIED_USER", "ADMIN")
                        // Background jobs of Edit file, results saved to "My file"
                        .requestMatchers("/api/jobs", "/api/jobs/**").hasAnyRole("VERIFIED_USER", "ADMIN")
                        .anyRequest().permitAll())
                .oauth2ResourceServer(o -> o
                        .jwt(j -> j.jwtAuthenticationConverter(converter))
                        .authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler(forbidden))
                .exceptionHandling(e -> e.authenticationEntryPoint(unauthorized).accessDeniedHandler(forbidden));
        return http.build();
    }

    private static void write(HttpServletResponse res, ObjectMapper json, int status, String message) throws IOException {
        res.setStatus(status);
        res.setCharacterEncoding("UTF-8");
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        json.writeValue(res.getOutputStream(), Map.of("message", message));
    }
}
