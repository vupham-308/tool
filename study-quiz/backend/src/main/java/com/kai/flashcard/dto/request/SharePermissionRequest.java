package com.kai.flashcard.dto.request;

import com.kai.flashcard.model.SharePermission;

/** Changes the permission of one person the set is shared with. */
public record SharePermissionRequest(SharePermission permission) {
}
