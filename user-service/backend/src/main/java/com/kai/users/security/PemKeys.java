package com.kai.users.security;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.MessageDigest;
import java.security.interfaces.RSAPrivateCrtKey;
import java.security.interfaces.RSAPublicKey;
import java.security.spec.PKCS8EncodedKeySpec;
import java.security.spec.RSAPublicKeySpec;
import java.util.Base64;

/**
 * Reads / creates the RSA JWT signing key from a PEM file (PKCS#8). JDK only.
 * The first time, with no file, it creates a 2048-bit key and saves it, so restarts do not invalidate issued tokens.
 */
public final class PemKeys {

    private static final String BEGIN = "-----BEGIN PRIVATE KEY-----";
    private static final String END = "-----END PRIVATE KEY-----";

    private PemKeys() {
    }

    /** Result: the key pair + whether it was just created (for logging). */
    public record Loaded(KeyPair keyPair, boolean created) {
        public RSAPublicKey publicKey() { return (RSAPublicKey) keyPair.getPublic(); }
        public RSAPrivateCrtKey privateKey() { return (RSAPrivateCrtKey) keyPair.getPrivate(); }
    }

    public static Loaded loadOrCreate(Path file) throws IOException, GeneralSecurityException {
        if (Files.exists(file)) return new Loaded(read(Files.readString(file, StandardCharsets.US_ASCII)), false);
        KeyPairGenerator gen = KeyPairGenerator.getInstance("RSA");
        gen.initialize(2048);
        KeyPair kp = gen.generateKeyPair();
        Path dir = file.toAbsolutePath().getParent();
        if (dir != null) Files.createDirectories(dir);
        Path tmp = file.resolveSibling(file.getFileName() + ".tmp");
        Files.writeString(tmp, write(kp), StandardCharsets.US_ASCII);
        try {
            Files.setPosixFilePermissions(tmp, PosixFilePermissions.fromString("rw-------"));
        } catch (UnsupportedOperationException ignored) {
            // Windows: no POSIX permissions
        }
        Files.move(tmp, file);
        return new Loaded(kp, true);
    }

    public static KeyPair read(String pem) throws GeneralSecurityException {
        int b = pem.indexOf(BEGIN);
        int e = pem.indexOf(END);
        if (b < 0 || e < b) throw new GeneralSecurityException("Key file is not in PEM PKCS#8 format (BEGIN PRIVATE KEY).");
        byte[] der = Base64.getMimeDecoder().decode(pem.substring(b + BEGIN.length(), e));
        KeyFactory kf = KeyFactory.getInstance("RSA");
        RSAPrivateCrtKey priv = (RSAPrivateCrtKey) kf.generatePrivate(new PKCS8EncodedKeySpec(der));
        RSAPublicKey pub = (RSAPublicKey) kf.generatePublic(new RSAPublicKeySpec(priv.getModulus(), priv.getPublicExponent()));
        return new KeyPair(pub, priv);
    }

    public static String write(KeyPair kp) {
        String body = Base64.getMimeEncoder(64, "\n".getBytes(StandardCharsets.US_ASCII))
                .encodeToString(kp.getPrivate().getEncoded());
        return BEGIN + "\n" + body + "\n" + END + "\n";
    }

    /** Key id (kid) = first 16 characters of SHA-256(public key), stable across restarts. */
    public static String keyId(RSAPublicKey pub) throws GeneralSecurityException {
        byte[] h = MessageDigest.getInstance("SHA-256").digest(pub.getEncoded());
        return Base64.getUrlEncoder().withoutPadding().encodeToString(h).substring(0, 16);
    }
}
