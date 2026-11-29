package com.kai.users.config;

import java.io.IOException;
import java.nio.file.Path;
import java.time.Clock;
import java.util.List;
import java.util.Map;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.AuthenticationException;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import com.fasterxml.jackson.databind.ObjectMapper;

import jakarta.servlet.http.HttpServletResponse;

import com.kai.users.repository.UserSessionRepository;
import com.kai.users.security.JwtKeys;
import com.kai.users.security.LoginThrottle;
import com.kai.users.security.PemKeys;
import com.kai.users.security.RevokedTokenException;
import com.kai.users.security.UserJwtConverter;

/**
 * Stateless API: every request carries the header "Authorization: Bearer &lt;JWT&gt;".
 * <ul>
 *   <li>Public: POST /api/auth/login, /api/auth/refresh, /api/auth/logout; GET /.well-known/jwks.json, /api/health</li>
 *   <li>ADMIN only: /api/admin/** (users at /api/admin/users, sessions at /api/admin/sessions)</li>
 *   <li>Signed in: the rest of /api/** (e.g. /api/me)</li>
 * </ul>
 */
@Configuration
@EnableWebSecurity
public class SecurityConfig {

    private static final Logger log = LoggerFactory.getLogger(SecurityConfig.class);

    @Bean
    public JwtKeys jwtKeys(AppProperties props) throws Exception {
        Path file = Path.of(props.jwt().keyFile());
        PemKeys.Loaded loaded = PemKeys.loadOrCreate(file);
        if (loaded.created()) {
            log.warn("Created a new JWT signing key at {}. Back up this file: losing it invalidates every issued token.",
                    file.toAbsolutePath());
        }
        return new JwtKeys(loaded, PemKeys.keyId(loaded.publicKey()));
    }

    @Bean
    public JwtEncoder jwtEncoder(JwtKeys keys) {
        return new NimbusJwtEncoder(keys.signingSource());
    }

    @Bean
    public JwtDecoder jwtDecoder(JwtKeys keys, AppProperties props) throws Exception {
        NimbusJwtDecoder decoder = NimbusJwtDecoder.withPublicKey(keys.publicKey()).build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(props.jwt().issuer()));
        return decoder;
    }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public LoginThrottle loginThrottle(AppProperties props) {
        return new LoginThrottle(props.maxLoginFails(), props.loginFailWindow(), Clock.systemUTC());
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http, UserSessionRepository sessions, ObjectMapper json)
            throws Exception {
        AuthenticationEntryPoint unauthorized = (req, res, ex) ->
                writeError(res, json, HttpServletResponse.SC_UNAUTHORIZED, unauthorizedMessage(ex));
        AccessDeniedHandler forbidden = (req, res, ex) ->
                writeError(res, json, HttpServletResponse.SC_FORBIDDEN, "You do not have permission to perform this action.");

        http.csrf(c -> c.disable())
                .cors(Customizer.withDefaults())
                .httpBasic(b -> b.disable())
                .formLogin(f -> f.disable())
                .sessionManagement(s -> s.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(a -> a
                        .requestMatchers(HttpMethod.POST, "/api/auth/login", "/api/auth/refresh", "/api/auth/logout")
                        .permitAll()
                        .requestMatchers(HttpMethod.GET, "/.well-known/jwks.json", "/api/health").permitAll()
                        .requestMatchers("/error").permitAll()
                        .requestMatchers("/api/admin", "/api/admin/**").hasRole("ADMIN")
                        .requestMatchers("/api/**").authenticated()
                        .anyRequest().denyAll())
                .oauth2ResourceServer(o -> o
                        .bearerTokenResolver(bearerTokenResolver())
                        .jwt(j -> j.jwtAuthenticationConverter(new UserJwtConverter(sessions)))
                        .authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler(forbidden))
                .exceptionHandling(e -> e
                        .authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler(forbidden));
        return http.build();
    }

    /**
     * Ignore the Authorization header on /api/auth/**: clients usually attach an (expired) access token to every request,
     * otherwise the call to /api/auth/refresh itself would be rejected with 401.
     */
    static BearerTokenResolver bearerTokenResolver() {
        DefaultBearerTokenResolver standard = new DefaultBearerTokenResolver();
        return req -> req.getRequestURI().startsWith(req.getContextPath() + "/api/auth/") ? null : standard.resolve(req);
    }

    /** Only enables CORS when CORS_ORIGINS is set (other tools calling the API from the browser on another domain). */
    @Bean
    public CorsConfigurationSource corsConfigurationSource(AppProperties props) {
        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        List<String> origins = props.corsOrigins();
        if (origins != null && !origins.isEmpty()) {
            CorsConfiguration c = new CorsConfiguration();
            c.setAllowedOriginPatterns(origins);
            c.setAllowedMethods(List.of("GET", "POST", "PATCH", "DELETE", "OPTIONS"));
            c.setAllowedHeaders(List.of("Authorization", "Content-Type"));
            c.setMaxAge(3600L);
            source.registerCorsConfiguration("/**", c);
        }
        return source;
    }

    private static String unauthorizedMessage(AuthenticationException ex) {
        if (ex instanceof RevokedTokenException) return ex.getMessage();
        if (ex instanceof InvalidBearerTokenException) return "Your session is invalid or has expired, please sign in again.";
        return "Authentication required.";
    }

    private static void writeError(HttpServletResponse res, ObjectMapper json, int status, String message)
            throws IOException {
        res.setStatus(status);
        res.setCharacterEncoding("UTF-8");
        res.setContentType(MediaType.APPLICATION_JSON_VALUE);
        json.writeValue(res.getOutputStream(), Map.of("message", message));
    }
}
