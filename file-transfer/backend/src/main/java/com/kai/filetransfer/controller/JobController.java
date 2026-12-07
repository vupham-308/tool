package com.kai.filetransfer.controller;

import java.io.IOException;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.dto.response.JobResponse;
import com.kai.filetransfer.model.PdfJob;
import com.kai.filetransfer.service.FileService;
import com.kai.filetransfer.service.JobService;

import jakarta.servlet.http.HttpServletRequest;

/**
 * Background jobs of Edit file: VERIFIED_USER / ADMIN only (SecurityConfig). The body of POST is the multipart form
 * the page would send to Stirling-PDF, passed on as it is (Spring's multipart parsing is off).
 */
@RestController
@RequestMapping("/api/jobs")
public class JobController {

    private final JobService jobs;

    public JobController(JobService jobs) {
        this.jobs = jobs;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.ACCEPTED)
    public JobResponse submit(@AuthenticationPrincipal Jwt jwt, @RequestParam String path,
                              @RequestParam(required = false) String tool, @RequestParam String name,
                              @RequestParam Long retentionMinutes, HttpServletRequest req) throws IOException {
        PdfJob j = jobs.submit(FileController.caller(jwt), path, tool, name, retentionMinutes, req.getContentType(),
                req.getInputStream());
        return JobResponse.of(j, jobs.waiting(j));
    }

    @GetMapping
    public List<JobResponse> list(@AuthenticationPrincipal Jwt jwt) {
        return jobs.mine(FileController.caller(jwt)).stream().map(j -> JobResponse.of(j, jobs.waiting(j))).toList();
    }

    @GetMapping("/{id}")
    public JobResponse get(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        PdfJob j = jobs.get(FileController.caller(jwt), id);
        return JobResponse.of(j, jobs.waiting(j));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void dismiss(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        jobs.dismiss(FileController.caller(jwt), id);
    }
}
