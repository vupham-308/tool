package com.kai.users.util;

/** Guesses a device name from the User-Agent, e.g. "Windows · Chrome", "iPhone · Safari". Only to help users recognize it. */
public final class DeviceNames {

    private DeviceNames() {
    }

    public static String fromUserAgent(String ua) {
        if (ua == null || ua.isBlank()) return "Unknown device";
        String os = ua.contains("iPhone") ? "iPhone"
                : ua.contains("iPad") ? "iPad"
                : ua.contains("Android") ? "Android"
                : ua.contains("Windows") ? "Windows"
                : ua.contains("Mac OS X") || ua.contains("Macintosh") ? "Mac"
                : ua.contains("Linux") || ua.contains("CrOS") ? "Linux"
                : null;
        String browser = ua.contains("Edg/") ? "Edge"
                : ua.contains("OPR/") ? "Opera"
                : ua.contains("Firefox/") || ua.contains("FxiOS") ? "Firefox"
                : ua.contains("Chrome/") || ua.contains("CriOS") ? "Chrome"
                : ua.contains("Safari/") ? "Safari"
                : null;
        if (os == null && browser == null) {
            // Apps / scripts (curl, okhttp, Java...): take the first name
            String first = ua.strip().split("[\\s/;(]", 2)[0];
            return clean(first.isEmpty() ? "App" : first);
        }
        if (os == null) return browser;
        return browser == null ? os : os + " · " + browser;
    }

    /** Strips control characters, truncates the length. */
    public static String clean(String s) {
        if (s == null) return null;
        String t = s.replaceAll("[\\p{Cntrl}<>]", "").strip();
        if (t.isEmpty()) return null;
        return t.length() > 100 ? t.substring(0, 100) : t;
    }
}
