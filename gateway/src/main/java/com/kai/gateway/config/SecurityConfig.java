package com.kai.gateway.config;

import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.security.config.annotation.web.reactive.EnableWebFluxSecurity;
import org.springframework.security.config.web.server.ServerHttpSecurity;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusReactiveJwtDecoder;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.authentication.JwtGrantedAuthoritiesConverter;
import org.springframework.security.oauth2.server.resource.authentication.ReactiveJwtAuthenticationConverterAdapter;
import org.springframework.security.oauth2.server.resource.web.server.authentication.ServerBearerTokenAuthenticationConverter;
import org.springframework.security.web.server.SecurityWebFilterChain;
import org.springframework.security.web.server.ServerAuthenticationEntryPoint;
import org.springframework.security.web.server.authorization.ServerAccessDeniedHandler;
import org.springframework.security.web.server.context.NoOpServerSecurityContextRepository;
import org.springframework.security.web.server.authentication.ServerAuthenticationConverter;

import com.kai.gateway.exception.JsonResponses;

import reactor.core.publisher.Mono;

/**
 * Checks at the door (layer 1). Services behind still verify the token signature and authorize (layer 2),
 * so the gateway forwards the Authorization header untouched instead of a home-made header.
 * <ul>
 *   <li>With a token: signature / expiry / iss are always checked; invalid or expired -> 401 right at the door.</li>
 *   <li>Paths that require sign-in (sets, file storage, account, PDF tools...): no token -> 401.</li>
 *   <li>Admin APIs of every service (/[app]/api/admin/**): ADMIN role only, otherwise 403.</li>
 *   <li>Everything else is public: UI pages, study-quiz guest mode, P2P file transfer,
 *       shared file download links, sign-in / token refresh.</li>
 * </ul>
 * Public keys come from user-service's JWKS (cached, not fetched on every request).
 */
@Configuration
@EnableWebFluxSecurity
public class SecurityConfig {

    /** Sign-in / refresh / sign-out: ignore the Authorization header (clients often attach an already expired token). */
    private static final String AUTH_PATH = "/user-service/api/auth/";

    @Bean
    public ReactiveJwtDecoder jwtDecoder(AppProperties props) {
        NimbusReactiveJwtDecoder decoder = NimbusReactiveJwtDecoder.withJwkSetUri(props.auth().jwksUrl()).build();
        decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(props.auth().issuer()));
        return decoder;
    }

    @Bean
    public SecurityWebFilterChain securityFilterChain(ServerHttpSecurity http) {
        JwtGrantedAuthoritiesConverter roles = new JwtGrantedAuthoritiesConverter();
        roles.setAuthoritiesClaimName("role");
        roles.setAuthorityPrefix("ROLE_");
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(roles);

        ServerAuthenticationEntryPoint unauthorized = (exchange, ex) -> JsonResponses.write(exchange.getResponse(),
                HttpStatus.UNAUTHORIZED, "Your session is invalid or has expired, please sign in again.");
        ServerAccessDeniedHandler forbidden = (exchange, ex) -> JsonResponses.write(exchange.getResponse(),
                HttpStatus.FORBIDDEN, "You do not have permission to perform this action.");

        http.csrf(c -> c.disable())
                .httpBasic(b -> b.disable())
                .formLogin(f -> f.disable())
                .logout(l -> l.disable())
                .securityContextRepository(NoOpServerSecurityContextRepository.getInstance())
                .authorizeExchange(a -> a
                        // Admin APIs of every service (shared convention /api/admin/**): ADMIN only
                        .pathMatchers("/*/api/admin", "/*/api/admin/**").hasRole("ADMIN")
                        // Shared file download links: anyone with the link can download
                        .pathMatchers("/file-transfer/api/files/s/**").permitAll()
                        // Sign-in required
                        .pathMatchers("/study-quiz/api/sets", "/study-quiz/api/sets/**",
                                "/file-transfer/api/files", "/file-transfer/api/files/**",
                                "/file-transfer/api/jobs", "/file-transfer/api/jobs/**",
                                "/user-service/api/me", "/user-service/api/me/**",
                                "/pdf-tools/api/**").authenticated()
                        .anyExchange().permitAll())
                .oauth2ResourceServer(o -> o
                        .bearerTokenConverter(bearerTokenConverter())
                        .jwt(j -> j.jwtAuthenticationConverter(new ReactiveJwtAuthenticationConverterAdapter(converter)))
                        .authenticationEntryPoint(unauthorized)
                        .accessDeniedHandler(forbidden))
                .exceptionHandling(e -> e.authenticationEntryPoint(unauthorized).accessDeniedHandler(forbidden));
        return http.build();
    }

    /** Reads the token from the Authorization header, except on user-service's sign-in APIs. */
    static ServerAuthenticationConverter bearerTokenConverter() {
        ServerBearerTokenAuthenticationConverter standard = new ServerBearerTokenAuthenticationConverter();
        return exchange -> exchange.getRequest().getPath().value().startsWith(AUTH_PATH)
                ? Mono.empty()
                : standard.convert(exchange);
    }
}
