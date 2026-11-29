package com.kai.gateway.support;

import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.interfaces.RSAPrivateKey;
import java.security.interfaces.RSAPublicKey;
import java.time.Duration;
import java.time.Instant;

import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtEncoder;
import org.springframework.security.oauth2.jwt.NimbusReactiveJwtDecoder;
import org.springframework.security.oauth2.jwt.ReactiveJwtDecoder;

import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;

/** Test-only RSA key: signs tokens like user-service, and a decoder using its public key (instead of JWKS). */
public final class TestTokens {

    public static final String ISSUER = "user-service";
    private static final KeyPair KEYS = generate();
    private static final KeyPair OTHER_KEYS = generate();

    private TestTokens() {
    }

    public static String token(String sub, String role) {
        return sign(KEYS, sub, role, ISSUER, Instant.now().plus(Duration.ofMinutes(15)));
    }

    public static String expired(String sub, String role) {
        return sign(KEYS, sub, role, ISSUER, Instant.now().minus(Duration.ofMinutes(5)));
    }

    /** Signed with a different key (forged). */
    public static String forged(String sub, String role) {
        return sign(OTHER_KEYS, sub, role, ISSUER, Instant.now().plus(Duration.ofMinutes(15)));
    }

    public static String wrongIssuer(String sub, String role) {
        return sign(KEYS, sub, role, "someone-else", Instant.now().plus(Duration.ofMinutes(15)));
    }

    private static String sign(KeyPair keys, String sub, String role, String issuer, Instant exp) {
        RSAKey jwk = new RSAKey.Builder((RSAPublicKey) keys.getPublic()).privateKey((RSAPrivateKey) keys.getPrivate())
                .keyID("test").build();
        NimbusJwtEncoder encoder = new NimbusJwtEncoder(new ImmutableJWKSet<>(new JWKSet(jwk)));
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer).subject(sub).claim("role", role)
                .issuedAt(exp.minus(Duration.ofMinutes(15))).expiresAt(exp)
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId("test").build();
        return encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    private static KeyPair generate() {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("RSA");
            g.initialize(2048);
            return g.generateKeyPair();
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    /** Replaces the real JWKS decoder with the test public key. */
    @TestConfiguration
    public static class DecoderConfig {
        @Bean
        @Primary
        public ReactiveJwtDecoder testJwtDecoder() {
            NimbusReactiveJwtDecoder decoder = NimbusReactiveJwtDecoder.withPublicKey((RSAPublicKey) KEYS.getPublic()).build();
            decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer(ISSUER));
            return decoder;
        }
    }
}
