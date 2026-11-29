package com.kai.filetransfer.controller;

import java.util.UUID;

import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.dto.response.AdminFileListResponse;
import com.kai.filetransfer.dto.response.AdminFileResponse;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.service.FileService;

/**
 * File storage administration (ADMIN only, enforced in SecurityConfig and at the gateway):
 * <pre>
 * GET    /api/admin/files?page=0&size=50   every stored file of every user (no download links)
 * DELETE /api/admin/files/{id}             delete any file
 * </pre>
 */
@RestController
@RequestMapping("/api/admin/files")
public class AdminFileController {

    private static final int MAX_PAGE_SIZE = 100;

    private final FileService files;

    public AdminFileController(FileService files) {
        this.files = files;
    }

    @GetMapping
    public AdminFileListResponse list(@RequestParam(defaultValue = "0") int page,
                                      @RequestParam(defaultValue = "50") int size) {
        int p = Math.max(0, page);
        int s = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        Page<StoredFile> result = files.all(PageRequest.of(p, s, Sort.by(Sort.Direction.DESC, "createdAt")));
        return new AdminFileListResponse(result.map(AdminFileResponse::of).getContent(), result.getTotalElements(), p, s);
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable UUID id) {
        files.adminDelete(id);
    }
}
