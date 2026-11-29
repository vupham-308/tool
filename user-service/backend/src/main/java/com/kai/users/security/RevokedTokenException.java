package com.kai.users.security;

import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;

/** Token with a valid signature that is no longer valid (user locked / deleted / role changed / password changed). */
public class RevokedTokenException extends InvalidBearerTokenException {
    public RevokedTokenException(String message) {
        super(message);
    }
}
