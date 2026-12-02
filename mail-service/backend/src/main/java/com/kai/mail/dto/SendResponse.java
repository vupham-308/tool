package com.kai.mail.dto;

/** status: SENT (accepted by Brevo, messageId = Brevo's id) | DRY_RUN (only logged). */
public record SendResponse(String id, String status, String messageId, int recipients) {
}
