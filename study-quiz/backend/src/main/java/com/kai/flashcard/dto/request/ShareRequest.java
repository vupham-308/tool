package com.kai.flashcard.dto.request;

import com.kai.flashcard.model.SharePermission;

/** Shares the set with an email (sharing again with an existing email = change permission). */
public record ShareRequest(String email, SharePermission permission) {
}
