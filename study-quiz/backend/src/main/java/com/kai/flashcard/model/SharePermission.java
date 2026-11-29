package com.kai.flashcard.model;

/** Permission the owner grants another account. */
public enum SharePermission {
    /** View, study, own progress + history. */
    VIEW,
    /** Like VIEW, plus editing questions / renaming the set. */
    EDIT
}
