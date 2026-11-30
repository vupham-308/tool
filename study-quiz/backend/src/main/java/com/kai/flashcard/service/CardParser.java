package com.kai.flashcard.service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.kai.flashcard.dto.response.ParseResponse;

/**
 * Splits text pasted by the user into a card list: "Key - Answer" lines,
 * 2-column tables copied from Word / Excel (pasted as "Key[Tab]Answer"), or Quizlet page text.
 */
public final class CardParser {

    /** CUSTOM: the separator typed by the user (see {@link #parseText(String, Separator, String)}). */
    public enum Separator { AUTO, DASH, TAB, COLON, EQUALS, SEMICOLON, CUSTOM;
        public static Separator of(String s) {
            if (s == null || s.isBlank()) return AUTO;
            try { return valueOf(s.strip().toUpperCase(Locale.ROOT)); }
            catch (IllegalArgumentException e) { return AUTO; }
        }
    }

    private static final int CI = Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE;

    private static final Pattern LIST_PREFIX = Pattern.compile("^\\s*(?:\\d{1,4}\\s*[.)]|[•●▪◦·*]|-(?=\\s))\\s*");
    /** Row-number column of a table pasted from Word / Excel: "1[Tab]Invoice[Tab]Hoa don". */
    private static final Pattern TABLE_INDEX = Pattern.compile("^\\d{1,4}\\t+(?=.*\\t)");
    private static final Pattern[] AUTO_SEPS = {
            Pattern.compile("\\t+"),
            Pattern.compile("\\s+[-–—]\\s+"),
            Pattern.compile("\\s*[–—]\\s*"),
            Pattern.compile("\\s+=\\s+"),
            Pattern.compile("\\s*=\\s*"),
    };
    private static final Pattern DASH = Pattern.compile("\\s*[–—]\\s*|\\s+-\\s+");
    private static final Pattern TAB = Pattern.compile("\\t+");
    private static final Pattern COLON = Pattern.compile("\\s*[:：]\\s*");
    private static final Pattern EQUALS = Pattern.compile("\\s*=\\s*");
    private static final Pattern SEMICOLON = Pattern.compile("\\s*;\\s*");

    private static final Pattern SET_NAME = Pattern.compile("^tên bộ(?: thẻ)?\\s*[:：]\\s*(.+)$", CI);
    private static final Pattern COMMENT = Pattern.compile("^(#|//)");
    /** Table header row (the first card row): "Tu vung | Nghia" (Vocabulary | Meaning), "Key | Dap an"... */
    private static final Pattern HEADER_ANSWER = Pattern.compile("đáp án|định nghĩa|^nghĩa|answer|definition|mặt sau", CI);
    private static final Set<String> HEADER_WORDS = Set.of(
            "key", "keys", "thuật ngữ", "từ", "từ vựng", "câu hỏi", "term", "question", "mặt trước", "khái niệm", "stt");

    private static final Pattern QZ_HEAD = Pattern.compile(
            "^\\s*(?:Terms in this set|Thuật ngữ trong học phần này|Thuật ngữ trong bộ này)\\s*\\((\\d+)\\)\\s*$",
            CI | Pattern.MULTILINE);
    private static final Pattern QZ_TITLE = Pattern.compile("^Title:\\s*(.+)$", Pattern.MULTILINE);
    private static final Pattern QZ_TITLE_SUFFIX = Pattern.compile("\\s*(?:Flashcards|Thẻ ghi nhớ)?\\s*\\|\\s*Quizlet\\s*$", CI);

    private CardParser() {}

    /** Tries the Quizlet format first, otherwise splits line by line. */
    public static ParseResponse parseText(String text, Separator sep) {
        return parseText(text, sep, null);
    }

    /**
     * Same, with the separator typed by the user when sep is CUSTOM (split at its first occurrence on each line,
     * spaces around it trimmed). A blank custom separator falls back to AUTO.
     */
    public static ParseResponse parseText(String text, Separator sep, String custom) {
        Pattern customSep = null;
        if (sep == Separator.CUSTOM) {
            if (custom == null || custom.isBlank()) sep = Separator.AUTO;
            else customSep = Pattern.compile("\\s*" + Pattern.quote(custom.strip()) + "\\s*");
        }
        ParseResponse qz = parseQuizlet(text);
        if (qz != null && !qz.cards().isEmpty()) return qz;

        List<ParseResponse.Card> cards = new ArrayList<>();
        List<String> skipped = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        String name = null;
        boolean first = true;

        for (String raw : text.split("\\r?\\n")) {
            String line = raw.replace(' ', ' ').strip();
            if (line.isEmpty()) continue;
            if (COMMENT.matcher(line).find()) { skipped.add(line); continue; }
            Matcher nm = SET_NAME.matcher(line);
            if (nm.matches()) { name = nm.group(1).strip(); continue; }
            String[] r = customSep != null
                    ? splitLine(TABLE_INDEX.matcher(line).replaceFirst(""), customSep)
                    : splitLine(TABLE_INDEX.matcher(line).replaceFirst(""), sep);
            if (r == null) { skipped.add(line); continue; }
            // Only treated as a header when pasted from a table (has a Tab), to avoid dropping a first card like "Ham so - Dinh nghia ..."
            boolean header = first && line.indexOf('\t') >= 0
                    && (HEADER_WORDS.contains(norm(r[0])) || HEADER_ANSWER.matcher(r[1]).find());
            first = false;
            if (!header) add(cards, seen, r[0], r[1]);
        }
        return new ParseResponse(name, cards, skipped, "", "lines");
    }

    /**
     * Quizlet page text: after the heading "Terms in this set (N)" come alternating term / definition lines.
     * Returns null if it is not Quizlet text.
     */
    public static ParseResponse parseQuizlet(String text) {
        Matcher m = QZ_HEAD.matcher(text);
        if (!m.find()) return null;
        int n = Integer.parseInt(m.group(1));
        List<String> lines = text.substring(m.end()).lines().map(String::strip).filter(s -> !s.isEmpty()).toList();
        List<String> take = lines.subList(0, Math.min(lines.size(), n * 2));
        List<ParseResponse.Card> cards = new ArrayList<>();
        for (int i = 0; i + 1 < take.size(); i += 2) cards.add(new ParseResponse.Card(take.get(i), take.get(i + 1)));

        String name = null;
        Matcher t = QZ_TITLE.matcher(text);
        if (t.find()) {
            name = QZ_TITLE_SUFFIX.matcher(t.group(1)).replaceAll("").replace('　', ' ').strip();
            if (name.isEmpty()) name = null;
        }
        String warn = cards.size() < n
                ? "Quizlet reports %d cards but only %d were read. Please review the list below.".formatted(n, cards.size())
                : "";
        return new ParseResponse(name, cards, List.of(), warn, "quizlet");
    }

    static String[] splitLine(String line, Separator sep) {
        line = LIST_PREFIX.matcher(line).replaceFirst("").strip();
        String[] m = null;
        if (sep == Separator.AUTO) {
            for (Pattern p : AUTO_SEPS) {
                m = trySplit(p, line);
                if (m != null) break;
            }
        } else {
            m = trySplit(switch (sep) {
                case DASH -> DASH;
                case TAB -> TAB;
                case COLON -> COLON;
                case EQUALS -> EQUALS;
                case SEMICOLON -> SEMICOLON;
                case AUTO, CUSTOM -> throw new IllegalStateException();
            }, line);
        }
        return finish(m);
    }

    /** Splits a line at the first match of a custom separator pattern. */
    static String[] splitLine(String line, Pattern custom) {
        line = LIST_PREFIX.matcher(line).replaceFirst("").strip();
        return finish(trySplit(custom, line));
    }

    private static String[] finish(String[] m) {
        if (m == null) return null;
        String k = m[0].strip();
        String a = m[1].replaceAll("\\t+", " ").strip();
        return k.isEmpty() || a.isEmpty() ? null : new String[] {k, a};
    }

    private static String[] trySplit(Pattern p, String line) {
        Matcher x = p.matcher(line);
        return x.find() ? new String[] {line.substring(0, x.start()), line.substring(x.end())} : null;
    }

    private static void add(List<ParseResponse.Card> cards, Set<String> seen, String k, String a) {
        if (seen.add(norm(k) + '\u0000' + norm(a))) cards.add(new ParseResponse.Card(k, a));
    }

    /** Normalizes for comparison: NFC, lowercase, strip quotes, collapse spaces, strip trailing punctuation. */
    static String norm(String s) {
        String t = Normalizer.normalize(s, Normalizer.Form.NFC).toLowerCase(Locale.ROOT);
        t = t.replaceAll("[“”\"'‘’`]", "").replaceAll("\\s+", " ").replaceAll("[\\s.,;:!?…]+$", "");
        return t.strip();
    }
}
