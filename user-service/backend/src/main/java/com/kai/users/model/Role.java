package com.kai.users.model;

/** A user's role across the whole system. Stored as text (users.role column). */
public enum Role {
    /** Administrator: manages users, changes roles. */
    ADMIN,
    /** Verified user (approved by ADMIN). Tools may unlock extra features for this group. */
    VERIFIED_USER,
    /** Regular user, the default for new accounts. */
    USER
}
