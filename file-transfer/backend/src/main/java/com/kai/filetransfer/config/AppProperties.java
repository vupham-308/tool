package com.kai.filetransfer.config;

import java.time.Duration;
import java.util.List;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.util.unit.DataSize;

/** Settings read from application.properties (prefix "app"), overridable with environment variables. */
@ConfigurationProperties("app")
public record AppProperties(
        /* Limit per send (all files added up) for a plain USER (signed out: nothing goes through the server) */
        DataSize maxTransfer,
        /* Limit per send for verified accounts (VERIFIED_USER / ADMIN), direct or through R2 temporary files */
        DataSize verifiedMaxTransfer,
        int maxFiles,
        Duration roomTtl,
        Duration roomMaxAge,
        int maxRooms,
        int maxRoomsPerIp,
        int maxJoinFails,
        Duration joinFailWindow,
        DataSize relayQuota,
        List<String> allowedOrigins,
        Ice ice,
        Auth auth,
        Storage storage,
        Jobs jobs,
        Mail mail) {

    public record Ice(List<String> stun, String turnUrl, String turnUsername, String turnCredential) {
    }

    /**
     * Sign-in through user-service.
     * jwksUrl: the server fetches token verification keys here; issuer: expected iss claim;
     * publicUrl: the browser calls this to sign in / refresh tokens (e.g. /user-service or https://id.example.com).
     */
    public record Auth(String jwksUrl, String issuer, String publicUrl) {
    }

    /**
     * Cloudflare R2. Leaving accountId/endpoint or the keys empty disables storage.
     * verifiedDirectMax: VERIFIED_USER sends directly up to this size, larger goes through R2 (temporary file);
     * tempTtl: temporary files are deleted after this long unless extended; maxRetention: maximum retention;
     * userQuota: total stored size per verified account (VERIFIED_USER); basicQuota: the same for a plain USER;
     * partSize: size of each upload part.
     */
    public record Storage(String accountId, String endpoint, String bucket, String accessKeyId, String secretAccessKey,
                          DataSize verifiedDirectMax, Duration tempTtl, Duration maxRetention, DataSize userQuota,
                          DataSize partSize, DataSize basicQuota) {

        /** Storage quota of an account: verified (or ADMIN, not limited by checkQuota) / plain USER. */
        public long quotaFor(boolean verified) {
            return verified || basicQuota == null ? userQuota.toBytes() : basicQuota.toBytes();
        }

        public boolean enabled() {
            return notBlank(bucket) && notBlank(accessKeyId) && notBlank(secretAccessKey)
                    && (notBlank(endpoint) || notBlank(accountId));
        }

        public String resolvedEndpoint() {
            return notBlank(endpoint) ? endpoint : "https://" + accountId + ".r2.cloudflarestorage.com";
        }

        private static boolean notBlank(String s) {
            return s != null && !s.isBlank();
        }
    }

    /**
     * Background jobs of Edit file (VERIFIED_USER / ADMIN): the tool runs on Stirling-PDF here, the result goes to
     * "My file". stirlingUrl: Stirling on the shared Docker network; workers: jobs run at the same time;
     * perUser: jobs waiting or running per user; maxQueue: jobs waiting or running in all; maxInput: largest upload;
     * timeout: longest a job may run; dir: temporary files (empty = java.io.tmpdir/pdf-jobs); keep: jobs listed this long.
     */
    public record Jobs(String stirlingUrl, int workers, int perUser, int maxQueue, DataSize maxInput, Duration timeout,
                       String dir, Duration keep) {

        public boolean enabled() {
            return stirlingUrl != null && !stirlingUrl.isBlank();
        }
    }

    /**
     * E-mails through mail-service (only when a background job fails). Empty apiKey = no e-mails.
     * appUrl: the toolbox address put in the e-mail's button.
     */
    public record Mail(String url, String apiKey, String appUrl) {

        public boolean enabled() {
            return url != null && !url.isBlank() && apiKey != null && !apiKey.isBlank();
        }
    }
}
