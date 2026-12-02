package com.kai.flashcard.dto.response;

import java.util.List;

public record AdminSetPage(List<AdminSetResponse> items, long total, int page, int size) {
}
