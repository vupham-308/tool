package com.kai.users.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doAnswer;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;

import com.kai.users.exception.ApiException;
import com.kai.users.model.Role;
import com.kai.users.model.User;

/** Password change with an e-mailed code: right / wrong / expired codes, replaced codes, limits, mail errors. */
class PasswordOtpServiceTest {

    private final UUID session = UUID.randomUUID();
    private User user;
    private UserService users;
    private MailNotifier mail;
    private Instant now;
    private InMemoryOtpStore store;
    private PasswordOtpService otp;
    /** The last code "e-mailed". */
    private final AtomicReference<String> sent = new AtomicReference<>();

    @BeforeEach
    void setUp() {
        user = new User("an@example.com", "An", "hash", Role.USER);
        users = mock(UserService.class);
        when(users.checkOwnPasswordChange(eq(user.getId()), eq("old-password"), anyString())).thenReturn(user);
        when(users.hashPassword(anyString())).thenAnswer(i -> "bcrypt(" + i.getArgument(0) + ")");
        mail = mock(MailNotifier.class);
        when(mail.enabled()).thenReturn(true);
        doAnswer(i -> { sent.set(i.getArgument(1)); return null; }).when(mail).passwordCode(any(), anyString(), anyInt());
        now = Instant.parse("2026-12-03T08:00:00Z");
        store = new InMemoryOtpStore(() -> now);
        otp = new PasswordOtpService(users, mail, store, new Clock() {
            @Override public ZoneOffset getZone() { return ZoneOffset.UTC; }
            @Override public Clock withZone(java.time.ZoneId z) { return this; }
            @Override public Instant instant() { return now; }
        });
    }

    private PasswordOtpService.Started start() {
        return otp.start(user.getId(), session, "old-password", "new-password-1");
    }

    private static HttpStatus status(Throwable t) {
        return ((ApiException) t).getStatus();
    }

    @Test
    void rightCodeChangesThePassword() {
        PasswordOtpService.Started s = start();
        assertThat(s.otpRequired()).isTrue();
        assertThat(s.maskedEmail()).isEqualTo("a***@example.com");
        assertThat(s.expiresAt()).isEqualTo(now.plus(Duration.ofMinutes(5)));
        assertThat(sent.get()).matches("\\d{6}");
        verify(users, never()).applyOwnPasswordHash(any(), any(), anyString());

        otp.confirm(user.getId(), session, s.requestId(), sent.get());
        verify(users).applyOwnPasswordHash(user.getId(), session, "bcrypt(new-password-1)");
        // Used once only
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), sent.get()))
                .satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.GONE));
    }

    @Test
    void fiveWrongCodesCancelTheRequest() {
        PasswordOtpService.Started s = start();
        String wrong = sent.get().equals("000000") ? "111111" : "000000";
        for (int left = 4; left >= 1; left--) {
            int l = left;
            assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), wrong))
                    .hasMessageContaining(l + " attempts left").satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.BAD_REQUEST));
        }
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), wrong))
                .hasMessageContaining("Too many wrong codes");
        // Even the right code no longer works
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), sent.get()))
                .satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.GONE));
        verify(users, never()).applyOwnPasswordHash(any(), any(), anyString());
    }

    @Test
    void codeExpiresAfterFiveMinutes() {
        PasswordOtpService.Started s = start();
        now = now.plus(Duration.ofMinutes(5)).plusSeconds(1);
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), sent.get()))
                .hasMessageContaining("expired").satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.GONE));
    }

    @Test
    void newCodeReplacesTheOldOneAndCooldownApplies() {
        PasswordOtpService.Started first = start();
        String firstCode = sent.get();
        assertThatThrownBy(this::start).satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS))
                .hasMessageContaining("seconds");
        now = now.plusSeconds(61);
        PasswordOtpService.Started second = start();
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, first.requestId(), firstCode))
                .satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.GONE));
        otp.confirm(user.getId(), session, second.requestId(), sent.get());
        verify(users).applyOwnPasswordHash(user.getId(), session, "bcrypt(new-password-1)");
    }

    @Test
    void atMostFiveCodesPerHour() {
        for (int i = 0; i < 5; i++) {
            start();
            now = now.plusSeconds(61);
        }
        assertThatThrownBy(this::start).hasMessageContaining("Too many codes")
                .satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.TOO_MANY_REQUESTS));
        now = now.plus(Duration.ofHours(1));
        assertThat(start().otpRequired()).isTrue();
    }

    @Test
    void mailErrorCancelsTheCodeAndAllowsRetryAtOnce() {
        doThrow(new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "down")).when(mail).passwordCode(any(), anyString(), anyInt());
        assertThatThrownBy(this::start).satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
        doAnswer(i -> { sent.set(i.getArgument(1)); return null; }).when(mail).passwordCode(any(), anyString(), anyInt());
        assertThat(start().otpRequired()).isTrue();   // no 60 s wait after a failed send
    }

    @Test
    void wrongCurrentPasswordSendsNoCode() {
        when(users.checkOwnPasswordChange(eq(user.getId()), eq("bad"), anyString()))
                .thenThrow(new ApiException(HttpStatus.BAD_REQUEST, "Current password is incorrect."));
        assertThatThrownBy(() -> otp.start(user.getId(), session, "bad", "new-password-1")).hasMessageContaining("incorrect");
        verify(mail, never()).passwordCode(any(), anyString(), anyInt());
    }

    @Test
    void withoutMailThePasswordChangesAtOnce() {
        when(mail.enabled()).thenReturn(false);
        assertThat(start().otpRequired()).isFalse();
        verify(users).changeOwnPassword(user.getId(), session, "old-password", "new-password-1");
        verify(mail, never()).passwordCode(any(), anyString(), anyInt());
    }

    @Test
    void codeFormatIsChecked() {
        PasswordOtpService.Started s = start();
        assertThatThrownBy(() -> otp.confirm(user.getId(), session, s.requestId(), "12ab56"))
                .satisfies(t -> assertThat(status(t)).isEqualTo(HttpStatus.BAD_REQUEST));
    }
}
