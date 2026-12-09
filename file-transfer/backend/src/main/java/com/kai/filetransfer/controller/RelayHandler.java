package com.kai.filetransfer.controller;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.time.Clock;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.BinaryMessage;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.AbstractWebSocketHandler;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;

import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import com.kai.filetransfer.config.AppProperties;
import com.kai.filetransfer.service.RoomRegistry;

/**
 * One WebSocket connection per browser tab, at /ws.
 * <ul>
 *   <li>Text messages (JSON) = control: create, join (by code or token), signal, ping, leave.
 *       After every membership change both devices get "peers" (device list + IP).</li>
 *   <li>Binary messages = ENCRYPTED file data, forwarded untouched to the other device
 *       (only used when WebRTC P2P cannot connect). The server never decrypts or writes to disk.</li>
 * </ul>
 */
@Component
public class RelayHandler extends AbstractWebSocketHandler {

    public static final String ATTR_IP = "clientIp";

    private static final Logger log = LoggerFactory.getLogger(RelayHandler.class);
    /** Max send buffer per session; the client keeps at most 4 MB unacknowledged, so this is ample. */
    private static final int SEND_BUFFER_LIMIT = 16 * 1024 * 1024;
    private static final int SEND_TIME_LIMIT_MS = 20_000;

    private final RoomRegistry rooms;
    private final ObjectMapper json;
    private final Map<String, WebSocketSession> sessions = new ConcurrentHashMap<>();

    private final JwtDecoder jwtDecoder;

    public RelayHandler(AppProperties props, ObjectMapper json, JwtDecoder jwtDecoder) {
        this.json = json;
        this.jwtDecoder = jwtDecoder;
        this.rooms = new RoomRegistry(new RoomRegistry.Settings(
                props.roomTtl(), props.roomMaxAge(), props.maxRooms(), props.maxRoomsPerIp(),
                props.maxJoinFails(), props.joinFailWindow(), props.relayQuota().toBytes()),
                Clock.systemUTC());
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        sessions.put(session.getId(), new ConcurrentWebSocketSessionDecorator(
                session, SEND_TIME_LIMIT_MS, SEND_BUFFER_LIMIT,
                ConcurrentWebSocketSessionDecorator.OverflowStrategy.TERMINATE));
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        String id = session.getId();
        JsonNode msg;
        try {
            msg = json.readTree(message.getPayload());
        } catch (IOException e) {
            error(id, "bad_request");
            return;
        }
        String type = msg.path("t").asText("");
        switch (type) {
            case "ping" -> send(id, Map.of("t", "pong"));
            case "create" -> {
                leaveAndNotify(id);
                RoomRegistry.Identity who = identity(msg);
                if (who == null) { error(id, "auth_required"); return; }
                RoomRegistry.Result r = rooms.create(id, ip(session), msg.path("name").asText(""), who);
                if (r.ok()) {
                    send(id, Map.of("t", "created", "code", r.code(), "token", r.token()));
                    sendPeers(id);
                } else {
                    error(id, r.error());
                }
            }
            case "join" -> {
                leaveAndNotify(id);
                RoomRegistry.Identity who = identity(msg);
                if (who == null) { error(id, "auth_required"); return; }
                String name = msg.path("name").asText("");
                // Links / QR carry a token; typing carries the 6-digit code
                RoomRegistry.Result r = msg.hasNonNull("token")
                        ? rooms.joinToken(id, ip(session), msg.path("token").asText(null), name, who)
                        : rooms.join(id, ip(session), msg.path("code").asText(null), name, who);
                if (r.ok()) {
                    String via = r.via().name().toLowerCase(Locale.ROOT);
                    send(id, Map.of("t", "joined", "code", r.code(), "via", via));
                    send(r.hostId(), Map.of("t", "peer-joined", "via", via));
                    sendPeers(id);
                    sendPeers(r.hostId());
                } else {
                    error(id, r.error());
                }
            }
            case "signal" -> {
                // Key exchange / WebRTC between the 2 devices: forwarded as is, content is not read
                String peer = rooms.peerOf(id);
                if (peer == null) error(id, "no_peer");
                else sendRaw(peer, message);
            }
            case "leave" -> leaveAndNotify(id);
            case "auth" -> {
                // New token / role after joining the room: update the device list for both devices.
                // Signed out (or the token no longer valid): this device leaves the room.
                RoomRegistry.Identity who = identity(msg);
                if (who == null) {
                    leaveAndNotify(id);
                    error(id, "auth_required");
                    return;
                }
                if (rooms.setIdentity(id, who)) {
                    sendPeers(id);
                    String peer = rooms.peerOf(id);
                    if (peer != null) sendPeers(peer);
                }
            }
            default -> error(id, "bad_request");
        }
    }

    @Override
    protected void handleBinaryMessage(WebSocketSession session, BinaryMessage message) {
        String id = session.getId();
        String peer = rooms.peerOf(id);
        if (peer == null) return;
        int n = message.getPayloadLength();
        if (!rooms.addRelayBytes(id, n)) {
            error(id, "relay_quota");
            return;
        }
        // Copy into our own buffer: Tomcat may reuse its buffer after this method returns
        ByteBuffer copy = ByteBuffer.allocate(n);
        copy.put(message.getPayload().duplicate());
        copy.flip();
        sendRaw(peer, new BinaryMessage(copy));
    }

    @Override
    public void handleTransportError(WebSocketSession session, Throwable exception) {
        log.debug("Connection error {}: {}", session.getId(), exception.getMessage());
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        leaveAndNotify(session.getId());
        sessions.remove(session.getId());
    }

    @Scheduled(fixedDelay = 30_000)
    public void sweepExpiredRooms() {
        for (RoomRegistry.Expired e : rooms.sweep()) {
            for (String id : e.sessions()) send(id, Map.of("t", "expired"));
        }
    }

    public int roomCount() {
        return rooms.roomCount();
    }

    private void leaveAndNotify(String id) {
        RoomRegistry.Leave leave = rooms.leave(id);
        if (leave.peerToNotify() != null) {
            send(leave.peerToNotify(), Map.of("t", "peer-left", "closed", leave.roomClosed()));
            if (!leave.roomClosed()) sendPeers(leave.peerToNotify());
        }
    }

    /** Sends the room's device list (name, IP seen by the server, role, join time) to one session. */
    private void sendPeers(String id) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (RoomRegistry.Member m : rooms.members(id)) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("role", m.role());
            e.put("via", m.via() == null ? null : m.via().name().toLowerCase(Locale.ROOT));
            e.put("name", m.name());
            e.put("ip", m.ip());
            e.put("account", m.account());
            e.put("verified", m.verified());
            e.put("since", m.since().toEpochMilli());
            e.put("self", m.sessionId().equals(id));
            list.add(e);
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("t", "peers");
        payload.put("list", list);
        send(id, payload);
    }

    private void error(String id, RoomRegistry.Error e) {
        error(id, e.name().toLowerCase(Locale.ROOT));
    }

    private void error(String id, String code) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("t", "error");
        m.put("code", code);
        send(id, m);
    }

    private void send(String id, Map<String, ?> payload) {
        try {
            sendRaw(id, new TextMessage(json.writeValueAsString(payload)));
        } catch (IOException e) {
            log.debug("Could not build JSON: {}", e.getMessage());
        }
    }

    private void sendRaw(String id, org.springframework.web.socket.WebSocketMessage<?> message) {
        WebSocketSession s = sessions.get(id);
        if (s == null || !s.isOpen()) return;
        try {
            s.sendMessage(message);
        } catch (Exception e) {
            // Receiver too slow (buffer full) or disconnected: close the session, the room gets cleaned up
            log.debug("Could not send to {}: {}", id, e.getMessage());
            try {
                s.close(CloseStatus.SESSION_NOT_RELIABLE);
            } catch (IOException ignored) {
                // already closed
            }
        }
    }

    /**
     * The "auth" field = user-service access token, required: signed out, nothing that goes through the server works
     * (a browser cannot put the token on the WebSocket upgrade, so it comes with create / join / auth).
     * Role VERIFIED_USER / ADMIN marks the device as verified (sends up to 2 GB instead of 100 MB).
     * Returns null when the token is missing, invalid or expired.
     */
    private RoomRegistry.Identity identity(JsonNode msg) {
        String token = msg.path("auth").asText("");
        if (token.isBlank()) return null;
        try {
            Jwt jwt = jwtDecoder.decode(token);
            String role = jwt.getClaimAsString("role");
            String name = jwt.getClaimAsString("name");
            String account = name != null && !name.isBlank() ? name : jwt.getClaimAsString("email");
            boolean verified = "VERIFIED_USER".equals(role) || "ADMIN".equals(role);
            return new RoomRegistry.Identity(account, verified);
        } catch (RuntimeException e) {
            log.debug("Invalid token on WebSocket: {}", e.getMessage());
            return null;
        }
    }

    private static String ip(WebSocketSession session) {
        Object ip = session.getAttributes().get(ATTR_IP);
        return ip == null ? "?" : ip.toString();
    }
}
