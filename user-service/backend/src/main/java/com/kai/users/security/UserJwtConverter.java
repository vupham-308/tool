package com.kai.users.security;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import org.springframework.core.convert.converter.Converter;
import org.springframework.security.authentication.AbstractAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationToken;

import com.kai.users.model.User;
import com.kai.users.model.UserSession;
import com.kai.users.repository.UserSessionRepository;

/**
 * Inside this service the signature alone is not trusted: every request checks the session (sid) is still active, the
 * user is still enabled, and "ver" matches the DB. So sign-out / session revoke / user lock / role change apply here at once.
 * Authorities come from the role in the DB, not from the token.
 */
public class UserJwtConverter implements Converter<Jwt, AbstractAuthenticationToken> {

    private final UserSessionRepository sessions;

    public UserJwtConverter(UserSessionRepository sessions) {
        this.sessions = sessions;
    }

    @Override
    public AbstractAuthenticationToken convert(Jwt jwt) {
        UUID sid = uuid(jwt.getClaim("sid"));
        UserSession s = sessions.findWithUser(sid)
                .orElseThrow(() -> new RevokedTokenException("This session no longer exists."));
        if (!s.isActive(Instant.now())) {
            throw new RevokedTokenException("Your session has ended, please sign in again.");
        }
        User u = s.getUser();
        Object ver = jwt.getClaim("ver");
        if (!u.getId().toString().equals(jwt.getSubject()) || !u.isEnabled()) {
            throw new RevokedTokenException("Invalid session.");
        }
        if (!(ver instanceof Number n) || n.intValue() != u.getTokenVersion()) {
            // Permissions changed: the client calls /api/auth/refresh to get a token with the new role
            throw new RevokedTokenException("Your account permissions changed, please refresh your token.");
        }
        return new JwtAuthenticationToken(jwt,
                List.of(new SimpleGrantedAuthority("ROLE_" + u.getRole().name())), u.getId().toString());
    }

    private static UUID uuid(Object claim) {
        try {
            return UUID.fromString(String.valueOf(claim));
        } catch (IllegalArgumentException e) {
            throw new RevokedTokenException("Invalid token.");
        }
    }
}
