package com.kai.filetransfer.exception;

import org.springframework.http.HttpStatus;

/** Business error returned to the client as {"message": "..."} with the matching HTTP status. */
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
