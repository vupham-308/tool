package com.kai.flashcard.model;

/** The caller's role on a set. */
public enum SetRole {
    /** Owner: every permission, including share / revoke / delete the set. */
    OWNER,
    /** Shared with EDIT permission. */
    EDITOR,
    /** Shared with VIEW permission. */
    VIEWER;

    /** Which permission an action needs. */
    public enum Need { VIEW, EDIT, OWNER }

    public boolean allows(Need need) {
        return switch (need) {
            case VIEW -> true;
            case EDIT -> this != VIEWER;
            case OWNER -> this == OWNER;
        };
    }

    public static SetRole of(SharePermission p) {
        return p == SharePermission.EDIT ? EDITOR : VIEWER;
    }

    /** The higher of two roles (null = no role). */
    public static SetRole strongest(SetRole a, SetRole b) {
        if (a == null) return b;
        if (b == null) return a;
        return a.ordinal() <= b.ordinal() ? a : b;
    }
}
