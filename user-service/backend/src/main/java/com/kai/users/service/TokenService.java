package com.kai.users.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.UUID;

import org.springframework.security.oauth2.jose.jws.SignatureAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.stereotype.Service;

import com.kai.users.config.AppProperties;
import com.kai.users.model.User;
import com.kai.users.model.UserSession;
import com.kai.users.security.JwtKeys;

/**
 * Issues JWT access tokens (RS256, short-lived - 15 minutes by default). Claims:
 * sub = user id (UUIDv8), sid = sign-in session id, email, name, role, ver (permission version), iss, iat, exp, jti.
 */
@Service
public class TokenService {

    public record Issued(String value, Instant expiresAt, long expiresIn) {
    }

    private final JwtEncoder encoder;
    private final JwtKeys keys;
    private final String issuer;
    private final Duration ttl;
    private final Clock clock;

    public TokenService(JwtEncoder encoder, JwtKeys keys, AppProperties props) {
        this.encoder = encoder;
        this.keys = keys;
        this.issuer = props.jwt().issuer();
        this.ttl = props.jwt().accessTtl();
        this.clock = Clock.systemUTC();
    }

    public Issued issue(User u, UserSession session) {
        Instant now = clock.instant();
        Instant exp = now.plus(ttl);
        JwtClaimsSet claims = JwtClaimsSet.builder()
                .issuer(issuer)
                .issuedAt(now)
                .expiresAt(exp)
                .subject(u.getId().toString())
                .id(UUID.randomUUID().toString())
                .claim("email", u.getEmail())
                .claim("name", u.getDisplayName())
                .claim("role", u.getRole().name())
                .claim("sid", session.getId().toString())
                .claim("ver", u.getTokenVersion())
                .build();
        JwsHeader header = JwsHeader.with(SignatureAlgorithm.RS256).keyId(keys.keyId()).build();
        String value = encoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
        return new Issued(value, exp, ttl.toSeconds());
    }
}
