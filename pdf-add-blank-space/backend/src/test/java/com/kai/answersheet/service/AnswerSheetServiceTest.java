package com.kai.answersheet.service;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import java.io.ByteArrayOutputStream;

import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.junit.jupiter.api.Test;

import com.kai.answersheet.model.LayoutSettings;

class AnswerSheetServiceTest {

    private final AnswerSheetService service = new AnswerSheetService();
    private final LayoutSettings defaults = new LayoutSettings(9.5, 15, 8);

    @Test
    void widensEveryPageAndKeepsRotationInMind() throws Exception {
        try (PDDocument src = new PDDocument(); PDDocument out = new PDDocument()) {
            src.addPage(new PDPage(PDRectangle.A4));
            PDPage rotated = new PDPage(PDRectangle.A4);
            rotated.setRotation(90);
            src.addPage(rotated);

            AnswerSheetService.Result r = service.build(src, out, defaults);

            assertEquals(2, r.pages());
            float a4w = PDRectangle.A4.getWidth(), a4h = PDRectangle.A4.getHeight();
            assertEquals(a4w * 1.5f, out.getPage(0).getMediaBox().getWidth(), 0.01);
            assertEquals(a4h, out.getPage(0).getMediaBox().getHeight(), 0.01);
            // Page rotated 90 degrees: display width = A4 height
            assertEquals(a4h * 1.5f, out.getPage(1).getMediaBox().getWidth(), 0.01);
            assertEquals(a4w, out.getPage(1).getMediaBox().getHeight(), 0.01);

            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            out.save(bytes);
            try (PDDocument reread = Loader.loadPDF(bytes.toByteArray())) {
                assertEquals(2, reread.getNumberOfPages());
            }
        }
    }

    @Test
    void rejectsOutOfRangeSettings() {
        assertThrows(IllegalArgumentException.class, () -> new LayoutSettings(3, 15, 8));
        assertThrows(IllegalArgumentException.class, () -> new LayoutSettings(9.5, 40, 8));
    }
}
