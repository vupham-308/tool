package com.kai.users.service;

import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.DefaultRedisScript;
import org.springframework.stereotype.Component;

/**
 * Redis implementation (shared Redis, see redis/README.md). Keys:
 * <pre>
 * pwchange:{user}            hash  requestId, codeHash, newPasswordHash, attempts   (expires with the code: 5 min)
 * pwchange:cooldown:{user}   "1"   no new code before it expires                    (60 s)
 * pwchange:hourly:{user}     count code requests in the current hour              (1 h from the first)
 * </pre>
 * The code check is a Lua script, so reading, counting wrong attempts and deleting happen in one atomic step.
 */
@Component
public class RedisOtpStore implements OtpStore {

    private static final String CONFIRM_LUA = """
            local k = KEYS[1]
            if redis.call('EXISTS', k) == 0 then return {'NOT_FOUND'} end
            if redis.call('HGET', k, 'requestId') ~= ARGV[1] then return {'NOT_FOUND'} end
            if redis.call('HGET', k, 'codeHash') == ARGV[2] then
              local p = redis.call('HGET', k, 'newPasswordHash')
              redis.call('DEL', k)
              return {'OK', p}
            end
            local a = redis.call('HINCRBY', k, 'attempts', 1)
            local max = tonumber(ARGV[3])
            if a >= max then
              redis.call('DEL', k)
              return {'LOCKED'}
            end
            return {'WRONG', tostring(max - a)}
            """;

    @SuppressWarnings("rawtypes")
    private static final DefaultRedisScript<List> CONFIRM = new DefaultRedisScript<>(CONFIRM_LUA, List.class);

    private final StringRedisTemplate redis;

    public RedisOtpStore(StringRedisTemplate redis) {
        this.redis = redis;
    }

    private static String key(UUID u) { return "pwchange:" + u; }
    private static String cooldownKey(UUID u) { return "pwchange:cooldown:" + u; }
    private static String hourlyKey(UUID u) { return "pwchange:hourly:" + u; }

    @Override
    public void save(UUID user, Pending p, Duration ttl) {
        String k = key(user);
        redis.delete(k);
        redis.opsForHash().putAll(k, Map.of("requestId", p.requestId(), "codeHash", p.codeHash(),
                "newPasswordHash", p.newPasswordHash(), "attempts", "0"));
        redis.expire(k, ttl);
    }

    @Override
    @SuppressWarnings("unchecked")
    public Confirm confirm(UUID user, String requestId, String codeHash, int maxAttempts) {
        List<Object> r = redis.execute(CONFIRM, List.of(key(user)), requestId, codeHash, String.valueOf(maxAttempts));
        String status = r == null || r.isEmpty() ? "NOT_FOUND" : String.valueOf(r.get(0));
        return switch (status) {
            case "OK" -> new Confirm(Confirm.Status.OK, String.valueOf(r.get(1)), 0);
            case "WRONG" -> new Confirm(Confirm.Status.WRONG, null, Integer.parseInt(String.valueOf(r.get(1))));
            case "LOCKED" -> new Confirm(Confirm.Status.LOCKED, null, 0);
            default -> new Confirm(Confirm.Status.NOT_FOUND, null, 0);
        };
    }

    @Override
    public void clear(UUID user) {
        redis.delete(key(user));
    }

    @Override
    public boolean startCooldown(UUID user, Duration d) {
        return Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(cooldownKey(user), "1", d));
    }

    @Override
    public long cooldownLeftSeconds(UUID user) {
        Long t = redis.getExpire(cooldownKey(user));
        return t == null || t < 0 ? 0 : t;
    }

    @Override
    public void endCooldown(UUID user) {
        redis.delete(cooldownKey(user));
    }

    @Override
    public long countRequest(UUID user, Duration window) {
        Long n = redis.opsForValue().increment(hourlyKey(user));
        if (n != null && n == 1) redis.expire(hourlyKey(user), window);
        return n == null ? 0 : n;
    }
}
