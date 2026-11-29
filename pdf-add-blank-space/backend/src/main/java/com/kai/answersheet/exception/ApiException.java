package com.kai.answersheet.exception;

import org.springframework.http.HttpStatus;

/** Error returned to the user; the message is shown directly in the UI. */
public class ApiException extends RuntimeException {

    private final HttpStatus status;

    public ApiException(HttpStatus status, String message) {
        super(message);
        this.status = status;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
