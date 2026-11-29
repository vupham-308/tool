package com.kai.answersheet.controller;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;

import jakarta.servlet.http.HttpServletResponse;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.io.IOUtils;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.pdmodel.encryption.InvalidPasswordException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import com.kai.answersheet.exception.ApiException;
import com.kai.answersheet.model.LayoutSettings;
import com.kai.answersheet.service.AnswerSheetService;

@RestController
@RequestMapping("/api")
public class AnswerSheetController {

    private final AnswerSheetService service;
    private final Semaphore slots;

    public AnswerSheetController(AnswerSheetService service,
                                 @Value("${app.max-concurrent-jobs:2}") int maxJobs) {
        this.service = service;
        this.slots = new Semaphore(Math.max(1, maxJobs), true);
    }

    @PostMapping(value = "/answer-sheet", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public void build(@RequestParam("file") MultipartFile file,
                      @RequestParam(defaultValue = "9.5") double gap,
                      @RequestParam(defaultValue = "15") double margin,
                      @RequestParam(defaultValue = "8") double inset,
                      HttpServletResponse response) throws IOException, InterruptedException {

        if (file.isEmpty()) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "No PDF file selected.");
        }
        LayoutSettings settings = new LayoutSettings(gap, margin, inset);

        if (!slots.tryAcquire(90, TimeUnit.SECONDS)) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "The server is busy, please try again in a few minutes.");
        }
        Path input = Files.createTempFile("answer-sheet-", ".pdf");
        try {
            file.transferTo(input);
            try (PDDocument src = open(input);
                 PDDocument out = new PDDocument(IOUtils.createTempFileOnlyStreamCache())) {

                AnswerSheetService.Result result = service.build(src, out, settings);

                response.setContentType(MediaType.APPLICATION_PDF_VALUE);
                response.setHeader(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment()
                        .filename(outputName(file.getOriginalFilename()), StandardCharsets.UTF_8)
                        .build().toString());
                response.setHeader("X-Page-Count", String.valueOf(result.pages()));
                response.setHeader("X-Page-Width", String.valueOf(result.firstWidth()));
                response.setHeader("X-Page-Height", String.valueOf(result.firstHeight()));
                out.save(response.getOutputStream());
            }
        } finally {
            Files.deleteIfExists(input);
            slots.release();
        }
    }

    private static PDDocument open(Path input) {
        try {
            PDDocument doc = Loader.loadPDF(input.toFile(), IOUtils.createTempFileOnlyStreamCache());
            if (doc.getNumberOfPages() == 0) {
                doc.close();
                throw new ApiException(HttpStatus.BAD_REQUEST, "The PDF file has no pages.");
            }
            return doc;
        } catch (InvalidPasswordException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "This file is password-protected. Remove the password and try again.");
        } catch (IOException e) {
            throw new ApiException(HttpStatus.BAD_REQUEST,
                    "Could not read this PDF. The file may be corrupted or not a PDF.");
        }
    }

    static String outputName(String original) {
        String base = original == null ? "" : original.substring(Math.max(original.lastIndexOf('/'), original.lastIndexOf('\\')) + 1);
        base = base.replaceFirst("(?i)\\.pdf$", "").strip();
        return (base.isEmpty() ? "tai_lieu" : base) + "_co_cho_viet.pdf";
    }
}
