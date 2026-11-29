package com.kai.filetransfer.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;

import org.junit.jupiter.api.Test;

class RoomRegistryTest {

    /** A hand-controlled clock for testing expiry. */
    static final class FakeClock extends Clock {
        Instant now = Instant.parse("2026-01-01T00:00:00Z");
        @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(java.time.ZoneId zone) { return this; }
        @Override public Instant instant() { return now; }
        void advance(Duration d) { now = now.plus(d); }
    }

    private final FakeClock clock = new FakeClock();
    private final RoomRegistry reg = new RoomRegistry(new RoomRegistry.Settings(
            Duration.ofMinutes(10), Duration.ofHours(12), 5, 2, 3, Duration.ofMinutes(10), 1000), clock);

    @Test
    void createAndJoinPairsTwoSessions() {
        RoomRegistry.Result created = reg.create("A", "1.1.1.1", "PC");
        assertTrue(created.ok());
        assertTrue(created.code().matches("\\d{6}"));
        assertNull(reg.peerOf("A"));

        RoomRegistry.Result joined = reg.join("B", "2.2.2.2", created.code(), "Phone");
        assertTrue(joined.ok());
        assertEquals("A", joined.hostId());
        assertEquals("B", reg.peerOf("A"));
        assertEquals("A", reg.peerOf("B"));
    }

    @Test
    void roomHoldsOnlyTwoAndRejectsOwnCode() {
        String code = reg.create("A", "ip", "PC").code();
        assertEquals(RoomRegistry.Error.OWN_ROOM, reg.join("A", "ip", code, "Phone").error());
        assertTrue(reg.join("B", "ip2", code, "Phone").ok());
        assertEquals(RoomRegistry.Error.FULL, reg.join("C", "ip3", code, "Phone").error());
    }

    @Test
    void guestLeavingReopensRoomHostLeavingClosesIt() {
        String code = reg.create("A", "ip", "PC").code();
        reg.join("B", "ip2", code, "Phone");

        RoomRegistry.Leave l = reg.leave("B");
        assertEquals("A", l.peerToNotify());
        assertFalse(l.roomClosed());
        assertTrue(reg.join("C", "ip3", code, "Phone").ok(), "ma cu van dung duoc sau khi khach roi");

        RoomRegistry.Leave h = reg.leave("A");
        assertEquals("C", h.peerToNotify());
        assertTrue(h.roomClosed());
        assertNull(reg.peerOf("C"));
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.join("D", "ip4", code, "Phone").error());
        assertEquals(0, reg.roomCount());
    }

    @Test
    void wrongCodesAreRateLimitedPerIp() {
        String code = reg.create("A", "host", "PC").code();
        String wrong = code.equals("000000") ? "111111" : "000000";
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.join("X", "bad", wrong, "Phone").error());
        assertEquals(RoomRegistry.Error.BAD_CODE, reg.join("X", "bad", "12ab", "Phone").error());
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.join("X", "bad", wrong, "Phone").error());
        // 3 wrong attempts: even the right code is blocked
        assertEquals(RoomRegistry.Error.RATE_LIMITED, reg.join("X", "bad", code, "Phone").error());
        // other IPs are not affected
        assertTrue(reg.join("Y", "good", code, "Phone").ok());
        // Once the time window passes, retries are allowed again
        reg.leave("Y");
        clock.advance(Duration.ofMinutes(11));
        reg.sweep();
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.join("X", "bad", code, "Phone").error(), "phong da het han");
    }

    @Test
    void limitsRoomsPerIpAndTotal() {
        assertTrue(reg.create("A", "ip", "PC").ok());
        assertTrue(reg.create("B", "ip", "PC").ok());
        assertEquals(RoomRegistry.Error.IP_LIMIT, reg.create("C", "ip", "PC").error());
        assertTrue(reg.create("D", "ip2", "PC").ok());
        assertTrue(reg.create("E", "ip3", "PC").ok());
        assertTrue(reg.create("F", "ip4", "PC").ok());
        assertEquals(RoomRegistry.Error.TOO_MANY_ROOMS, reg.create("G", "ip5", "PC").error());
    }

    @Test
    void waitingRoomsExpireConnectedRoomsStay() {
        String c1 = reg.create("A", "ip", "PC").code();
        String c2 = reg.create("B", "ip2", "PC").code();
        reg.join("C", "ip3", c2, "Phone");

        clock.advance(Duration.ofMinutes(9));
        assertTrue(reg.sweep().isEmpty());
        clock.advance(Duration.ofMinutes(2));
        List<RoomRegistry.Expired> expired = reg.sweep();
        assertEquals(1, expired.size());
        assertEquals(c1, expired.get(0).code());
        assertEquals(List.of("A"), expired.get(0).sessions());
        assertEquals("C", reg.peerOf("B"));

        clock.advance(Duration.ofHours(12));
        List<RoomRegistry.Expired> old = reg.sweep();
        assertEquals(List.of("B", "C"), old.get(0).sessions());
        assertEquals(0, reg.roomCount());
    }

    @Test
    void relayQuotaIsPerRoom() {
        String code = reg.create("A", "ip", "PC").code();
        reg.join("B", "ip2", code, "Phone");
        assertTrue(reg.addRelayBytes("A", 600));
        assertTrue(reg.addRelayBytes("B", 400));
        assertFalse(reg.addRelayBytes("A", 1));
        assertFalse(reg.addRelayBytes("nobody", 1));
    }

    @Test
    void tokenJoinWorksAndIsTrackedSeparately() {
        RoomRegistry.Result created = reg.create("A", "1.1.1.1", "Windows · Chrome");
        assertTrue(created.token().matches("[A-Za-z0-9_-]{22}"), "token 128 bit base64url");
        assertEquals(RoomRegistry.Error.OWN_ROOM, reg.joinToken("A", "1.1.1.1", created.token(), "x").error());
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.joinToken("B", "2.2.2.2", "AAAAAAAAAAAAAAAAAAAAAA", "x").error());
        assertEquals(RoomRegistry.Error.BAD_CODE, reg.joinToken("B", "2.2.2.2", created.code(), "x").error(),
                "ma 6 so khong dung lam token");

        RoomRegistry.Result joined = reg.joinToken("B", "2.2.2.2", created.token(), "iPhone\u0000 · Safari");
        assertTrue(joined.ok());
        assertEquals(RoomRegistry.Via.TOKEN, joined.via());
        assertNull(joined.token(), "khong tra token cho khach");

        List<RoomRegistry.Member> m = reg.members("B");
        assertEquals(2, m.size());
        assertEquals("host", m.get(0).role());
        assertEquals("1.1.1.1", m.get(0).ip());
        assertEquals("Windows · Chrome", m.get(0).name());
        assertEquals("guest", m.get(1).role());
        assertEquals(RoomRegistry.Via.TOKEN, m.get(1).via());
        assertEquals("iPhone · Safari", m.get(1).name(), "ky tu dieu khien bi loai");
        assertEquals("2.2.2.2", m.get(1).ip());

        // Guest left: 1 device remains, the old link can join again; host left: the token stops working
        reg.leave("B");
        assertEquals(1, reg.members("A").size());
        assertTrue(reg.joinToken("C", "3.3.3.3", created.token(), "").ok());
        assertEquals(RoomRegistry.Via.TOKEN, reg.members("A").get(1).via());
        reg.leave("A");
        assertEquals(RoomRegistry.Error.NOT_FOUND, reg.joinToken("D", "4.4.4.4", created.token(), "").error());
        assertTrue(reg.members("C").isEmpty());
    }

    @Test
    void verifiedAccountsAreListed() {
        String code = reg.create("A", "ip", "PC", new RoomRegistry.Identity("Kai", true)).code();
        reg.join("B", "ip2", code, "Phone", RoomRegistry.Identity.GUEST);
        List<RoomRegistry.Member> m = reg.members("A");
        assertEquals("Kai", m.get(0).account());
        assertTrue(m.get(0).verified());
        assertNull(m.get(1).account());
        assertFalse(m.get(1).verified());
    }

    @Test
    void codeJoinIsMarkedAsCode() {
        String code = reg.create("A", "ip", "PC").code();
        assertEquals(RoomRegistry.Via.CODE, reg.join("B", "ip2", code, "Phone").via());
        assertEquals(RoomRegistry.Via.CODE, reg.members("A").get(1).via());
    }

    @Test
    void sessionCannotBeInTwoRooms() {
        String code = reg.create("A", "ip", "PC").code();
        assertEquals(RoomRegistry.Error.ALREADY_IN_ROOM, reg.create("A", "ip", "PC").error());
        reg.join("B", "ip2", code, "Phone");
        assertEquals(RoomRegistry.Error.ALREADY_IN_ROOM, reg.join("B", "ip2", code, "Phone").error());
    }
}
