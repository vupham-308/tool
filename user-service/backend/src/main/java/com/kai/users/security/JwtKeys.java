package com.kai.users.security;

import java.security.interfaces.RSAPublicKey;
import java.util.Map;

import com.nimbusds.jose.JWSAlgorithm;
import com.nimbusds.jose.jwk.JWKSet;
import com.nimbusds.jose.jwk.KeyUse;
import com.nimbusds.jose.jwk.RSAKey;
import com.nimbusds.jose.jwk.source.ImmutableJWKSet;
import com.nimbusds.jose.jwk.source.JWKSource;
import com.nimbusds.jose.proc.SecurityContext;

/** Current RSA key: the private key signs, the public key is published at /.well-known/jwks.json. */
public final class JwtKeys {

    private final RSAKey rsaKey;

    public JwtKeys(PemKeys.Loaded loaded, String keyId) {
        this.rsaKey = new RSAKey.Builder(loaded.publicKey())
                .privateKey(loaded.privateKey())
                .keyID(keyId)
                .keyUse(KeyUse.SIGNATURE)
                .algorithm(JWSAlgorithm.RS256)
                .build();
    }

    public String keyId() {
        return rsaKey.getKeyID();
    }

    public RSAPublicKey publicKey() throws com.nimbusds.jose.JOSEException {
        return rsaKey.toRSAPublicKey();
    }

    /** For signing (has the private key). */
    public JWKSource<SecurityContext> signingSource() {
        return new ImmutableJWKSet<>(new JWKSet(rsaKey));
    }

    /** Public key only, for other services to verify tokens. */
    public Map<String, Object> publicJwks() {
        return new JWKSet(rsaKey.toPublicJWK()).toJSONObject();
    }
}
