package com.kai.answersheet.model;

/**
 * Writing frame settings, in mm.
 *
 * @param gapMm    spacing between ruled lines
 * @param marginMm top / bottom / right margin of the writing frame
 * @param insetMm  distance from the divider to the start of the ruled lines
 */
public record LayoutSettings(double gapMm, double marginMm, double insetMm) {

    public static final double MIN_GAP = 6, MAX_GAP = 14;
    public static final double MIN_MARGIN = 5, MAX_MARGIN = 30;
    public static final double MIN_INSET = 0, MAX_INSET = 20;

    public LayoutSettings {
        check(gapMm, MIN_GAP, MAX_GAP, "Line spacing");
        check(marginMm, MIN_MARGIN, MAX_MARGIN, "Margin");
        check(insetMm, MIN_INSET, MAX_INSET, "Divider inset");
    }

    private static void check(double v, double min, double max, String label) {
        if (Double.isNaN(v) || v < min || v > max) {
            throw new IllegalArgumentException(
                    "%s must be between %s and %s mm.".formatted(label, fmt(min), fmt(max)));
        }
    }

    private static String fmt(double v) {
        return (v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v)).replace('.', ',');
    }
}
