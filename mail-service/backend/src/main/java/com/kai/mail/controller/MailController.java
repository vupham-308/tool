package com.kai.mail.controller;

import java.util.List;
import java.util.Map;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.kai.mail.config.ApiKeyFilter;
import com.kai.mail.config.AppProperties;
import com.kai.mail.dto.SendRequest;
import com.kai.mail.dto.SendResponse;
import com.kai.mail.service.MailService;
import com.kai.mail.service.TemplateService;

/**
 * Internal API for the other services (header X-Api-Key, see MAIL_CLIENTS):
 * <pre>
 * POST /api/mail/send        send one e-mail (template / Brevo template / own HTML) -> {id, status, messageId, recipients}
 * GET  /api/mail/templates   built-in templates and their params
 * GET  /api/health           public: {status, mode}
 * </pre>
 */
@RestController
public class MailController {

    private final MailService mail;
    private final TemplateService templates;
    private final AppProperties props;

    public MailController(MailService mail, TemplateService templates, AppProperties props) {
        this.mail = mail;
        this.templates = templates;
        this.props = props;
    }

    @PostMapping("/api/mail/send")
    public SendResponse send(@RequestAttribute(ApiKeyFilter.CLIENT) String client, @RequestBody SendRequest body) {
        return mail.send(client, body);
    }

    @GetMapping("/api/mail/templates")
    public List<Map<String, Object>> templates() {
        return templates.all().stream().map(t -> Map.<String, Object>of(
                "name", t.name(), "about", t.about(), "subject", t.subject(), "params", t.params(), "required", t.required())).toList();
    }

    @GetMapping("/api/health")
    public Map<String, String> health() {
        return Map.of("status", "ok", "mode", props.brevo().live() ? "live" : "dry-run");
    }
}
