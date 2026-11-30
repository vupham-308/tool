package com.kai.flashcard.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import java.util.List;

import org.junit.jupiter.api.Test;

import com.kai.flashcard.dto.response.ParseResponse;

class CardParserTest {

    @Test
    void splitsKeyAnswerLinesAndReadsSetName() {
        String text = """
                Tên bộ: Từ vựng công sở
                1. Deadline - Hạn chót hoàn thành công việc
                Budget – Ngân sách
                Contract\tHợp đồng
                Tiêu đề không có dấu phân cách
                Deadline - Hạn chót hoàn thành công việc
                """;
        ParseResponse r = CardParser.parseText(text, CardParser.Separator.AUTO);

        assertEquals("Từ vựng công sở", r.name());
        assertEquals(3, r.cards().size());
        assertEquals(new ParseResponse.Card("Deadline", "Hạn chót hoàn thành công việc"), r.cards().get(0));
        assertEquals(new ParseResponse.Card("Budget", "Ngân sách"), r.cards().get(1));
        assertEquals(new ParseResponse.Card("Contract", "Hợp đồng"), r.cards().get(2));
        assertEquals(List.of("Tiêu đề không có dấu phân cách"), r.skipped());
    }

    @Test
    void keepsHyphenatedWordsWhenSeparatorIsSpacedDash() {
        String[] r = CardParser.splitLine("Well-known - Nổi tiếng", CardParser.Separator.AUTO);
        assertEquals("Well-known", r[0]);
        assertEquals("Nổi tiếng", r[1]);
        assertNull(CardParser.splitLine("Không có phân cách", CardParser.Separator.AUTO));
    }

    @Test
    void readsTablePastedFromWordOrExcel() {
        // Table copied from Word / Excel: columns separated by Tab, first row is the header, with a row-number column
        String text = "STT\tTừ vựng\tNghĩa\n1\tInvoice\tHóa đơn\n2\tBudget\tNgân sách\n";
        ParseResponse r = CardParser.parseText(text, CardParser.Separator.AUTO);
        assertEquals(List.of(new ParseResponse.Card("Invoice", "Hóa đơn"), new ParseResponse.Card("Budget", "Ngân sách")),
                r.cards());

        ParseResponse noHeader = CardParser.parseText("Deadline\tHạn chót\n", CardParser.Separator.AUTO);
        assertEquals(List.of(new ParseResponse.Card("Deadline", "Hạn chót")), noHeader.cards());

        // First line is not a table: do not wrongly drop it even if the answer contains the word "dinh nghia" (definition)
        ParseResponse plain = CardParser.parseText("Hàm số - Định nghĩa của hàm số\n", CardParser.Separator.AUTO);
        assertEquals(1, plain.cards().size());
    }

    @Test
    void readsQuizletPageText() {
        String text = """
                Title: Bài 26 Flashcards | Quizlet
                Terms in this set (2)
                食べる
                ăn
                飲む
                uống
                Other sets by this creator
                """;
        ParseResponse r = CardParser.parseText(text, CardParser.Separator.AUTO);
        assertEquals("quizlet", r.source());
        assertEquals("Bài 26", r.name());
        assertEquals(List.of(new ParseResponse.Card("食べる", "ăn"), new ParseResponse.Card("飲む", "uống")), r.cards());
        assertEquals("", r.warn());
    }

    @Test
    void splitsAtCustomSeparatorTypedByUser() {
        String text = """
                Deadline | Hạn chót - không đổi
                Budget|Ngân sách | chi tiêu
                a.b => x
                Không có dấu
                """;
        ParseResponse r = CardParser.parseText(text, CardParser.Separator.CUSTOM, " | ");
        assertEquals(List.of(
                new ParseResponse.Card("Deadline", "Hạn chót - không đổi"),
                new ParseResponse.Card("Budget", "Ngân sách | chi tiêu")), r.cards());
        assertEquals(2, r.skipped().size());

        // Regex characters are taken literally
        ParseResponse arrow = CardParser.parseText("a.b => x\n", CardParser.Separator.CUSTOM, "=>");
        assertEquals(List.of(new ParseResponse.Card("a.b", "x")), arrow.cards());

        // Blank custom separator: auto
        ParseResponse blank = CardParser.parseText("Deadline - Hạn chót\n", CardParser.Separator.CUSTOM, "  ");
        assertEquals(List.of(new ParseResponse.Card("Deadline", "Hạn chót")), blank.cards());
    }
}
