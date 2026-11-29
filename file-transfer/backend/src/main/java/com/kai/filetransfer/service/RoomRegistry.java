package com.kai.filetransfer.service;

import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Deque;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * In-memory pairing rooms. Each room has exactly 2 seats: the creator (host) and the joiner (guest).
 * The joiner gets in one of two ways:
 * <ul>
 *   <li>6-digit code (typed) -> both devices must compare an extra 4-digit verification code;</li>
 *   <li>token in a link / QR (128 random bits, cannot be guessed) -> the link also carries a secret key that only
 *       lives in the browser, the two devices authenticate each other so no 4-digit code is needed.</li>
 * </ul>
 * Works only with WebSocket session ids (strings), no Spring dependency, to keep it easy to test.
 * Every method is synchronized: few rooms, very short operations.
 */
public final class RoomRegistry {

    public record Settings(Duration roomTtl, Duration roomMaxAge, int maxRooms, int maxRoomsPerIp,
                           int maxJoinFails, Duration joinFailWindow, long relayQuotaBytes) {
    }

    public enum Error {
        TOO_MANY_ROOMS, IP_LIMIT, BAD_CODE, NOT_FOUND, FULL, OWN_ROOM, RATE_LIMITED, ALREADY_IN_ROOM
    }

    /** How the guest joined the room. */
    public enum Via { CODE, TOKEN }

    /** A device in the room. role = host | guest; via = null for the host. */
    /**
     * A device in the room. role = host | guest; via = null for the host.
     * account / verified: user-service account (if signed in) as checked by the server from the token, null / false for guests.
     */
    public record Member(String sessionId, String role, Via via, String name, String ip, Instant since,
                         String account, boolean verified) {
    }

    /** Identity verified from the access token (or a guest). */
    public record Identity(String account, boolean verified) {
        public static final Identity GUEST = new Identity(null, false);
    }

    /** Result of create/join. On success: code, token (only returned to the host on create), hostId, via. */
    public record Result(String code, String token, String hostId, Via via, Error error) {
        static Result fail(Error e) { return new Result(null, null, null, null, e); }
        public boolean ok() { return error == null; }
    }

    /** peerToNotify = session to send "peer-left" to; roomClosed = the room was removed (host left). */
    public record Leave(String peerToNotify, boolean roomClosed) {
        static final Leave NONE = new Leave(null, false);
    }

    /** Expired rooms: sessions to notify with "expired". */
    public record Expired(String code, List<String> sessions) {
    }

    private static final Pattern CODE = Pattern.compile("\\d{6}");
    private static final Pattern TOKEN = Pattern.compile("[A-Za-z0-9_-]{22}");
    private static final int MAX_NAME = 40;

    private static final class Room {
        final String code;
        final String token;
        Member host;
        final Instant createdAt;
        Member guest;
        Instant waitingSince;
        long relayed;

        Room(String code, String token, Member host, Instant now) {
            this.code = code;
            this.token = token;
            this.host = host;
            this.createdAt = now;
            this.waitingSince = now;
        }

        String hostId() { return host.sessionId(); }
        String guestId() { return guest == null ? null : guest.sessionId(); }
    }

    private final Settings settings;
    private final Clock clock;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Room> byCode = new HashMap<>();
    private final Map<String, Room> byToken = new HashMap<>();
    private final Map<String, Room> bySession = new HashMap<>();
    private final Map<String, Deque<Instant>> joinFails = new HashMap<>();

    public RoomRegistry(Settings settings, Clock clock) {
        this.settings = settings;
        this.clock = clock;
    }

    public synchronized Result create(String sessionId, String ip, String name) {
        return create(sessionId, ip, name, Identity.GUEST);
    }

    public synchronized Result create(String sessionId, String ip, String name, Identity who) {
        if (bySession.containsKey(sessionId)) return Result.fail(Error.ALREADY_IN_ROOM);
        if (byCode.size() >= settings.maxRooms()) return Result.fail(Error.TOO_MANY_ROOMS);
        long ofIp = byCode.values().stream().filter(r -> r.host.ip().equals(ip)).count();
        if (ofIp >= settings.maxRoomsPerIp()) return Result.fail(Error.IP_LIMIT);

        String code;
        do {
            code = String.format("%06d", random.nextInt(1_000_000));
        } while (byCode.containsKey(code));
        String token;
        do {
            byte[] b = new byte[16];
            random.nextBytes(b);
            token = Base64.getUrlEncoder().withoutPadding().encodeToString(b);
        } while (byToken.containsKey(token));

        Instant now = clock.instant();
        Room room = new Room(code, token, new Member(sessionId, "host", null, cleanName(name), ip, now,
                who.account(), who.verified()), now);
        byCode.put(code, room);
        byToken.put(token, room);
        bySession.put(sessionId, room);
        return new Result(code, token, sessionId, null, null);
    }

    /** Join with a typed 6-digit code. */
    public synchronized Result join(String sessionId, String ip, String code, String name) {
        return doJoin(sessionId, ip, code, name, Via.CODE, Identity.GUEST);
    }

    public synchronized Result join(String sessionId, String ip, String code, String name, Identity who) {
        return doJoin(sessionId, ip, code, name, Via.CODE, who);
    }

    /** Join with the token from a link / QR. */
    public synchronized Result joinToken(String sessionId, String ip, String token, String name) {
        return doJoin(sessionId, ip, token, name, Via.TOKEN, Identity.GUEST);
    }

    public synchronized Result joinToken(String sessionId, String ip, String token, String name, Identity who) {
        return doJoin(sessionId, ip, token, name, Via.TOKEN, who);
    }

    private Result doJoin(String sessionId, String ip, String key, String name, Via via, Identity who) {
        Room current = bySession.get(sessionId);
        if (current != null) {
            boolean own = current.hostId().equals(sessionId)
                    && (via == Via.CODE ? current.code : current.token).equals(key);
            return Result.fail(own ? Error.OWN_ROOM : Error.ALREADY_IN_ROOM);
        }
        Instant now = clock.instant();
        Deque<Instant> fails = joinFails.get(ip);
        if (fails != null) {
            prune(fails, now);
            if (fails.size() >= settings.maxJoinFails()) return Result.fail(Error.RATE_LIMITED);
        }
        Pattern format = via == Via.CODE ? CODE : TOKEN;
        if (key == null || !format.matcher(key).matches()) {
            recordFail(ip, now);
            return Result.fail(Error.BAD_CODE);
        }
        Room room = (via == Via.CODE ? byCode : byToken).get(key);
        if (room == null) {
            recordFail(ip, now);
            return Result.fail(Error.NOT_FOUND);
        }
        if (room.hostId().equals(sessionId)) return Result.fail(Error.OWN_ROOM);
        if (room.guest != null) return Result.fail(Error.FULL);

        room.guest = new Member(sessionId, "guest", via, cleanName(name), ip, now, who.account(), who.verified());
        bySession.put(sessionId, room);
        return new Result(room.code, null, room.hostId(), via, null);
    }

    /** Sign-in / sign-out midway: update the device's account. Returns false if the session is in no room. */
    public synchronized boolean setIdentity(String sessionId, Identity who) {
        Room room = bySession.get(sessionId);
        if (room == null) return false;
        if (sessionId.equals(room.hostId())) {
            Member m = room.host;
            room.host = new Member(m.sessionId(), m.role(), m.via(), m.name(), m.ip(), m.since(), who.account(), who.verified());
        } else {
            Member m = room.guest;
            room.guest = new Member(m.sessionId(), m.role(), m.via(), m.name(), m.ip(), m.since(), who.account(), who.verified());
        }
        return true;
    }

    /** Id of the other session in the room, or null if nobody has paired yet. */
    public synchronized String peerOf(String sessionId) {
        Room room = bySession.get(sessionId);
        if (room == null || room.guest == null) return null;
        return sessionId.equals(room.hostId()) ? room.guestId() : room.hostId();
    }

    /** Devices in this session's room (empty if it is in no room). */
    public synchronized List<Member> members(String sessionId) {
        Room room = bySession.get(sessionId);
        if (room == null) return List.of();
        return room.guest == null ? List.of(room.host) : List.of(room.host, room.guest);
    }

    /** Adds bytes relayed through the server; false if the room's quota is exceeded. */
    public synchronized boolean addRelayBytes(String sessionId, long bytes) {
        Room room = bySession.get(sessionId);
        if (room == null) return false;
        if (room.relayed + bytes > settings.relayQuotaBytes()) return false;
        room.relayed += bytes;
        return true;
    }

    public synchronized Leave leave(String sessionId) {
        Room room = bySession.remove(sessionId);
        if (room == null) return Leave.NONE;
        if (sessionId.equals(room.hostId())) {
            removeRoom(room);
            if (room.guest != null) {
                bySession.remove(room.guestId());
                return new Leave(room.guestId(), true);
            }
            return new Leave(null, true);
        }
        // Guest left: the room reopens, the host can let another device (or the same one) back in with the old code / link
        room.guest = null;
        room.waitingSince = clock.instant();
        return new Leave(room.hostId(), false);
    }

    /** Removes rooms that waited or lived too long; cleans up the wrong-code list. */
    public synchronized List<Expired> sweep() {
        Instant now = clock.instant();
        List<Expired> out = new ArrayList<>();
        Iterator<Room> it = byCode.values().iterator();
        while (it.hasNext()) {
            Room r = it.next();
            boolean idle = r.guest == null && now.isAfter(r.waitingSince.plus(settings.roomTtl()));
            boolean old = now.isAfter(r.createdAt.plus(settings.roomMaxAge()));
            if (idle || old) {
                it.remove();
                byToken.remove(r.token);
                List<String> ids = new ArrayList<>(2);
                ids.add(r.hostId());
                bySession.remove(r.hostId());
                if (r.guest != null) {
                    ids.add(r.guestId());
                    bySession.remove(r.guestId());
                }
                out.add(new Expired(r.code, ids));
            }
        }
        joinFails.values().removeIf(d -> {
            prune(d, now);
            return d.isEmpty();
        });
        return out;
    }

    public synchronized int roomCount() {
        return byCode.size();
    }

    private void removeRoom(Room room) {
        byCode.remove(room.code);
        byToken.remove(room.token);
    }

    private static String cleanName(String name) {
        if (name == null) return "";
        String s = name.replaceAll("[\\p{Cntrl}<>]", "").strip();
        return s.length() > MAX_NAME ? s.substring(0, MAX_NAME) : s;
    }

    private void recordFail(String ip, Instant now) {
        joinFails.computeIfAbsent(ip, k -> new ArrayDeque<>()).addLast(now);
    }

    private void prune(Deque<Instant> fails, Instant now) {
        Instant cutoff = now.minus(settings.joinFailWindow());
        while (!fails.isEmpty() && fails.peekFirst().isBefore(cutoff)) fails.removeFirst();
    }
}
