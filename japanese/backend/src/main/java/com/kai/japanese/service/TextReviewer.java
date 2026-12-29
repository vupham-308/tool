package com.kai.japanese.service;

public interface TextReviewer {
    record Review(String status, String message, String suggestion, int start, int end) {}
    Review review(String reference, String typed, String profile);
}
