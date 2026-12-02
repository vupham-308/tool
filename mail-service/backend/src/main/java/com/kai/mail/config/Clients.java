package com.kai.mail.config;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Optional;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * Calling services and their API keys, from MAIL_CLIENTS ("user-service=KEY,study-quiz=KEY").
 * A request is accepted only with one of these keys in the X-Api-Key header; the key tells which client it is.
 */
@Component
public class Clients {

    private static final Logger log = LoggerFactory.getLogger(Clients.class);
    public static final int MIN_KEY_LENGTH = 24;

    private final Map<String, byte[]> keys = new LinkedHashMap<>();

    public Clients(AppProperties props) {
        String raw = props.clients() == null ? "" : props.clients();
        for (String part : raw.split(",")) {
            String p = part.strip();
            if (p.isEmpty()) continue;
            int eq = p.indexOf('=');
            String name = eq < 0 ? "" : p.substring(0, eq).strip();
            String key = eq < 0 ? "" : p.substring(eq + 1).strip();
            if (!name.matches("[a-z0-9][a-z0-9-]{0,39}") || key.length() < MIN_KEY_LENGTH) {
                throw new IllegalStateException("MAIL_CLIENTS: each entry must be name=key (name: a-z 0-9 -, key: at least "
                        + MIN_KEY_LENGTH + " characters). Bad entry: " + (name.isEmpty() ? "(no name)" : name));
            }
            keys.put(name, key.getBytes(StandardCharsets.UTF_8));
        }
        if (keys.isEmpty()) log.warn("MAIL_CLIENTS is empty: every request will be refused (401)");
        else log.info("Mail clients: {}", keys.keySet());
    }

    /** The client owning this key (constant-time comparison against every key). */
    public Optional<String> find(String apiKey) {
        if (apiKey == null || apiKey.isEmpty()) return Optional.empty();
        byte[] given = apiKey.getBytes(StandardCharsets.UTF_8);
        String found = null;
        for (Map.Entry<String, byte[]> e : keys.entrySet()) {
            if (MessageDigest.isEqual(given, e.getValue())) found = e.getKey();
        }
        return Optional.ofNullable(found);
    }
}
