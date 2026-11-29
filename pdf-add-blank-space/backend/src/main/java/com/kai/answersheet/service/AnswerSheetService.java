package com.kai.answersheet.service;

import java.awt.geom.AffineTransform;
import java.io.IOException;

import org.apache.pdfbox.multipdf.LayerUtility;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.PDPage;
import org.apache.pdfbox.pdmodel.PDPageContentStream;
import org.apache.pdfbox.pdmodel.common.PDRectangle;
import org.apache.pdfbox.pdmodel.graphics.form.PDFormXObject;
import org.apache.pdfbox.util.Matrix;
import org.springframework.stereotype.Service;

import com.kai.answersheet.model.LayoutSettings;

/**
 * Each original page is embedded as vector on the left of a new page 1.5 times as wide;
 * the rest on the right is a ruled frame for writing answers.
 */
@Service
public class AnswerSheetService {

    private static final float MM = 72f / 25.4f;
    private static final float WIDTH_FACTOR = 1.5f;

    /** Result: page count and display size (pt) of the first page of the original file. */
    public record Result(int pages, float firstWidth, float firstHeight) {}

    public Result build(PDDocument src, PDDocument out, LayoutSettings s) throws IOException {
        String title = src.getDocumentInformation().getTitle();
        if (title != null && !title.isBlank()) {
            out.getDocumentInformation().setTitle(title);
        }

        LayerUtility layers = new LayerUtility(out);
        float firstW = 0, firstH = 0;
        int index = 0;

        for (PDPage srcPage : src.getPages()) {
            PDRectangle cb = srcPage.getCropBox();
            float w = cb.getWidth(), h = cb.getHeight();
            int rot = ((srcPage.getRotation() % 360) + 360) % 360;
            boolean quarter = rot == 90 || rot == 270;
            float W = quarter ? h : w;   // display width of the original page
            float H = quarter ? w : h;   // display height

            // Original page as a Form XObject; the matrix is set manually to handle rotation like pdf-lib
            PDFormXObject form = layers.importPageAsForm(src, srcPage);
            form.setMatrix(new AffineTransform());
            form.setBBox(new PDRectangle(cb.getLowerLeftX(), cb.getLowerLeftY(), w, h));

            PDPage page = new PDPage(new PDRectangle(W * WIDTH_FACTOR, H));
            out.addPage(page);

            try (PDPageContentStream cs = new PDPageContentStream(out, page)) {
                // Original page, 1:1 scale
                cs.saveGraphicsState();
                cs.transform(placement(rot, W, H));
                cs.transform(Matrix.getTranslateInstance(-cb.getLowerLeftX(), -cb.getLowerLeftY()));
                cs.drawForm(form);
                cs.restoreGraphicsState();

                // Divider line
                cs.setStrokingColor(0.55f);
                cs.setLineWidth(0.6f);
                cs.moveTo(W, 0);
                cs.lineTo(W, H);
                cs.stroke();

                // Ruled lines
                float x0 = W + (float) s.insetMm() * MM;
                float x1 = W * WIDTH_FACTOR - (float) s.marginMm() * MM;
                float gap = (float) s.gapMm() * MM;
                float m = (float) s.marginMm() * MM;
                if (x1 > x0) {
                    cs.setStrokingColor(0.78f);
                    cs.setLineWidth(0.5f);
                    for (int k = 0; ; k++) {
                        float y = H - m - k * gap;
                        if (y < m - 0.01f) break;
                        cs.moveTo(x0, y);
                        cs.lineTo(x1, y);
                    }
                    cs.stroke();
                }
            }

            if (index++ == 0) {
                firstW = W;
                firstH = H;
            }
        }
        return new Result(src.getNumberOfPages(), firstW, firstH);
    }

    /**
     * Matrix placing the original page (local coordinates 0..w x 0..h) on the new page according to /Rotate,
     * so the page shows the right way up as in a PDF reader.
     */
    private static Matrix placement(int rot, float W, float H) {
        return switch (rot) {
            case 90 -> new Matrix(0, -1, 1, 0, 0, H);     // x = v,     y = H - u
            case 180 -> new Matrix(-1, 0, 0, -1, W, H);   // x = W - u, y = H - v
            case 270 -> new Matrix(0, 1, -1, 0, W, 0);    // x = W - v, y = u
            default -> new Matrix();
        };
    }
}
