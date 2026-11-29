package com.kai.users.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.Signature;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class PemKeysTest {

    @TempDir
    Path dir;

    @Test
    void createsKeyOnceThenReloadsSameKey() throws Exception {
        Path file = dir.resolve("sub/jwt.pem");
        PemKeys.Loaded first = PemKeys.loadOrCreate(file);
        assertTrue(first.created());
        assertTrue(Files.readString(file).startsWith("-----BEGIN PRIVATE KEY-----"));

        PemKeys.Loaded again = PemKeys.loadOrCreate(file);
        assertFalse(again.created());
        assertEquals(first.publicKey().getModulus(), again.publicKey().getModulus());
        assertEquals(PemKeys.keyId(first.publicKey()), PemKeys.keyId(again.publicKey()));
        assertEquals(16, PemKeys.keyId(again.publicKey()).length());

        // The reloaded key can sign, and the derived public key can verify
        Signature s = Signature.getInstance("SHA256withRSA");
        s.initSign(again.privateKey());
        s.update(new byte[] {1, 2, 3});
        byte[] sig = s.sign();
        Signature v = Signature.getInstance("SHA256withRSA");
        v.initVerify(first.publicKey());
        v.update(new byte[] {1, 2, 3});
        assertTrue(v.verify(sig));
    }

    @Test
    void rejectsGarbage() {
        assertThrows(GeneralSecurityException.class, () -> PemKeys.read("not a pem"));
    }
}
