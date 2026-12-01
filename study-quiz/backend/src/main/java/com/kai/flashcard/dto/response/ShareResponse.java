package com.kai.flashcard.dto.response;

import java.time.Instant;
import java.util.UUID;

import com.kai.flashcard.model.CollectionShare;
import com.kai.flashcard.model.SetShare;
import com.kai.flashcard.model.SharePermission;

/** One person the set / group is shared with (visible to the owner only). opened: the recipient opened the set at least once. */
public record ShareResponse(UUID id, String email, SharePermission permission, boolean opened, Instant createdAt,
                            Instant updatedAt) {

    public static ShareResponse from(SetShare s) {
        return new ShareResponse(s.getId(), s.getGranteeEmail(), s.getPermission(), s.getGranteeUserId() != null,
                s.getCreatedAt(), s.getUpdatedAt());
    }

    public static ShareResponse from(CollectionShare s) {
        return new ShareResponse(s.getId(), s.getGranteeEmail(), s.getPermission(), s.getGranteeUserId() != null,
                s.getCreatedAt(), s.getUpdatedAt());
    }
}
