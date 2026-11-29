package com.kai.users.dto.response;

import java.util.List;

public record PageResponse<T>(List<T> items, long total, int page, int size) {
}
