package com.kai.filetransfer.controller;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.kai.filetransfer.dto.request.CompleteUploadRequest;
import com.kai.filetransfer.dto.request.ExtendFileRequest;
import com.kai.filetransfer.dto.request.PartUrlsRequest;
import com.kai.filetransfer.dto.request.StartUploadRequest;
import com.kai.filetransfer.dto.response.FileListResponse;
import com.kai.filetransfer.dto.response.FileResponse;
import com.kai.filetransfer.dto.response.StartUploadResponse;
import com.kai.filetransfer.exception.ApiException;
import com.kai.filetransfer.model.StoredFile;
import com.kai.filetransfer.service.FileService;

/** R2 storage: VERIFIED_USER / ADMIN only (enforced in SecurityConfig). */
@RestController
@RequestMapping("/api/files")
public class FileController {

    private final FileService files;

    public FileController(FileService files) {
        this.files = files;
    }

    /** The caller's stored files. ADMIN sees everyone's files at /api/admin/files. */
    @GetMapping
    public FileListResponse list(@AuthenticationPrincipal Jwt jwt,
                                 @RequestParam(name = "sourceFeature", required = false) StoredFile.SourceFeature sourceFeature) {
        FileService.Caller c = caller(jwt);
        FileService.Usage u = files.usage(c);
        List<StoredFile> stored = sourceFeature == null ? files.mine(c) : files.mine(c, sourceFeature);
        List<FileResponse> mine = stored.stream().map(FileResponse::of).toList();
        return new FileListResponse(mine, u.usedBytes(), u.quotaBytes(), mine.size());
    }

    /** Start an upload: returns the part size, part count and URLs for up to the first 10 parts. */
    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public StartUploadResponse start(@AuthenticationPrincipal Jwt jwt, @RequestBody StartUploadRequest body) {
        if (body.size() == null) throw new ApiException(HttpStatus.BAD_REQUEST, "File size is required.");
        FileService.Started s = files.start(caller(jwt), body.name(), body.size(), body.type(),
                body.kind() == null ? StoredFile.Kind.KEEP : body.kind(), body.retentionMinutes(), body.batch(), body.sourceFeature());
        return new StartUploadResponse(FileResponse.of(s.file()), s.file().getPartSize(), s.file().getPartCount(), s.firstUrls());
    }

    @PostMapping("/{id}/parts")
    public Map<String, Object> parts(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody PartUrlsRequest body) {
        return Map.of("urls", files.partUrls(caller(jwt), id, body.partNumbers()));
    }

    @PostMapping("/{id}/complete")
    public FileResponse complete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody CompleteUploadRequest body) {
        return FileResponse.of(files.complete(caller(jwt), id, body.parts()));
    }

    /** Extend (and turn a temporary file into a kept one): keep for retentionMinutes from now. */
    @PatchMapping("/{id}")
    public FileResponse extend(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id, @RequestBody ExtendFileRequest body) {
        return FileResponse.of(files.extend(caller(jwt), id, body.retentionMinutes()));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal Jwt jwt, @PathVariable UUID id) {
        files.delete(caller(jwt), id);
    }

    static FileService.Caller caller(Jwt jwt) {
        return FileService.Caller.of(UUID.fromString(jwt.getSubject()), jwt.getClaimAsString("email"),
                jwt.getClaimAsString("role"));
    }
}
