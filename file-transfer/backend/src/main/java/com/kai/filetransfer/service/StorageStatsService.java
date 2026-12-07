package com.kai.filetransfer.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.redis.connection.RedisConnection;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.unit.DataSize;

import com.kai.filetransfer.client.R2Client;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.repository.StoredFileRepository;

/**
 * Numbers for the admin "Hệ thống" page: what R2 really holds (listing the bucket, cached because every page of the
 * listing is a billed operation), what the database thinks it holds, the biggest users, and whether Redis answers.
 */
@Service
public class StorageStatsService {

    /** At most 50 pages of 1000 objects per refresh (50 000 files): plenty for this app, bounded cost. */
    static final int MAX_PAGES = 50;
    static final Duration CACHE = Duration.ofMinutes(10);
    static final Duration MIN_REFRESH = Duration.ofSeconds(30);

    private record Cached(R2Client.Usage usage, Instant at) {
    }

    private final FileService files;
    private final StoredFileRepository repo;
    private final DataSize bucketLimit;
    private final boolean redisUsed;
    private final ObjectProvider<RedisConnectionFactory> redis;
    private final Clock clock;
    private volatile Cached cached;

    @Autowired
    public StorageStatsService(FileService files, StoredFileRepository repo,
                               @Value("${app.storage.bucket-limit:10GB}") DataSize bucketLimit,
                               @Value("${app.expiry.redis:false}") boolean redisUsed,
                               ObjectProvider<RedisConnectionFactory> redis) {
        this(files, repo, bucketLimit, redisUsed, redis, Clock.systemUTC());
    }

    StorageStatsService(FileService files, StoredFileRepository repo, DataSize bucketLimit, boolean redisUsed,
                        ObjectProvider<RedisConnectionFactory> redis, Clock clock) {
        this.files = files;
        this.repo = repo;
        this.bucketLimit = bucketLimit;
        this.redisUsed = redisUsed;
        this.redis = redis;
        this.clock = clock;
    }

    /** refresh: list the bucket again now (still not more often than every 30 s). */
    public Map<String, Object> stats(boolean refresh) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("enabled", files.enabled());
        out.put("bucket", files.bucketName());
        out.put("limitBytes", bucketLimit.toBytes());
        if (files.enabled()) out.put("r2", r2(refresh));
        out.put("database", database());
        out.put("topUsers", topUsers());
        out.put("redis", redis());
        return out;
    }

    private Map<String, Object> r2(boolean refresh) {
        Map<String, Object> m = new LinkedHashMap<>();
        Instant now = clock.instant();
        Cached c = cached;
        boolean stale = c == null || c.at().plus(CACHE).isBefore(now) || (refresh && c.at().plus(MIN_REFRESH).isBefore(now));
        if (stale) {
            try {
                c = new Cached(files.bucketUsage(MAX_PAGES), now);
                cached = c;
            } catch (RuntimeException e) {
                m.put("error", "Không đọc được R2: " + e.getMessage());
                if (c == null) return m;
            }
        }
        m.put("objects", c.usage().objects());
        m.put("bytes", c.usage().bytes());
        m.put("pendingUploads", c.usage().pendingUploads());
        m.put("truncated", c.usage().truncated());
        m.put("checkedAt", c.at().toString());
        return m;
    }

    private Map<String, Object> database() {
        long count = 0;
        long bytes = 0;
        Map<String, Object> byStatus = new LinkedHashMap<>();
        for (Object[] row : repo.totalsByStatus(StoredFile.Status.DELETED)) {
            long n = ((Number) row[1]).longValue();
            long b = ((Number) row[2]).longValue();
            count += n;
            bytes += b;
            byStatus.put(String.valueOf(row[0]), Map.of("files", n, "bytes", b));
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("files", count);
        m.put("bytes", bytes);
        m.put("byStatus", byStatus);
        return m;
    }

    private List<Map<String, Object>> topUsers() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (Object[] row : repo.topOwners(StoredFile.Status.DELETED, PageRequest.of(0, 10))) {
            Map<String, Object> u = new LinkedHashMap<>();
            u.put("id", String.valueOf((UUID) row[0]));
            u.put("email", row[1]);
            u.put("files", ((Number) row[2]).longValue());
            u.put("bytes", ((Number) row[3]).longValue());
            out.add(u);
        }
        return out;
    }

    /** "off" when this service does not use Redis (app.expiry.redis=false). */
    private Map<String, Object> redis() {
        Map<String, Object> m = new LinkedHashMap<>();
        if (!redisUsed) {
            m.put("status", "off");
            return m;
        }
        long t0 = System.nanoTime();
        RedisConnectionFactory f = redis.getIfAvailable();
        if (f == null) {
            m.put("status", "off");
            return m;
        }
        try (RedisConnection c = f.getConnection()) {
            String pong = c.ping();
            m.put("status", "PONG".equalsIgnoreCase(pong) ? "up" : "down");
        } catch (RuntimeException e) {
            m.put("status", "down");
            m.put("detail", e.getClass().getSimpleName());
        }
        m.put("ms", (System.nanoTime() - t0) / 1_000_000);
        return m;
    }
}
