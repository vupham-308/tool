package com.kai.users.util;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class DeviceNamesTest {

    @Test
    void guessesCommonDevices() {
        assertEquals("iPhone · Safari", DeviceNames.fromUserAgent(
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"));
        assertEquals("Windows · Chrome", DeviceNames.fromUserAgent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36"));
        assertEquals("Windows · Edge", DeviceNames.fromUserAgent(
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0"));
        assertEquals("Android · Chrome", DeviceNames.fromUserAgent(
                "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36"));
        assertEquals("curl", DeviceNames.fromUserAgent("curl/8.5.0"));
        assertEquals("Unknown device", DeviceNames.fromUserAgent(null));
    }

    @Test
    void cleansNames() {
        assertEquals("Laptop", DeviceNames.clean("  Lap\u0000top<> "));
        assertEquals(null, DeviceNames.clean("   "));
        assertEquals(100, DeviceNames.clean("x".repeat(300)).length());
    }
}
