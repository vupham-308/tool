package com.kai.japanese.service;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import com.kai.japanese.config.AppProperties;
import com.kai.japanese.exception.ApiException;
import com.kai.japanese.storage.R2Presigner;

/**
 * Links to the lesson files on R2 (folder library/japanese/, uploaded by hub/frontend/tools/choukai/prepare.py).
 * The bucket stays private: signed-in users get presigned GET URLs, used directly by fetch / &lt;audio&gt; / &lt;img&gt;.
 */
@Service
public class LibraryService {

    static final String PREFIX = "library/japanese/";
    /** Signed at the start of the hour, valid 2 hours: the same URL for a whole hour, so the browser can cache the file. */
    static final Duration TTL = Duration.ofHours(2);

    /** Letters, digits, "_", "-", "." in each segment; no empty, hidden or ".." segment; at most 10 segments. */
    static final Pattern PATH =
            Pattern.compile("[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}(/[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}){0,9}");

    private final R2Presigner r2;
    private final Clock clock;
    private final int maxPaths;

    public LibraryService(AppProperties props, Clock clock) {
        AppProperties.Storage s = props.storage();
        this.r2 = s.enabled()
                ? new R2Presigner(s.endpointUrl(), s.bucket().strip(), s.accessKeyId().strip(), s.secretAccessKey().strip())
                : null;
        this.clock = clock;
        this.maxPaths = props.limits().maxSignPaths();
    }

    /** path (relative to library/japanese/, e.g. choukai/26/A-01.mp3) -> presigned URL, in the order given. */
    public Map<String, String> sign(List<String> paths) {
        if (r2 == null) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Lesson storage (R2) is not configured.");
        if (paths == null || paths.isEmpty()) throw new ApiException(HttpStatus.BAD_REQUEST, "No file given.");
        if (paths.size() > maxPaths) throw new ApiException(HttpStatus.BAD_REQUEST, "At most " + maxPaths + " files per request.");
        Instant hour = clock.instant().truncatedTo(ChronoUnit.HOURS);
        Map<String, String> out = new LinkedHashMap<>();
        for (String p : paths) {
            if (p == null || !PATH.matcher(p).matches()) throw new ApiException(HttpStatus.BAD_REQUEST, "Invalid file path.");
            out.put(p, r2.presignGet(PREFIX + p, TTL.toSeconds(), hour));
        }
        return out;
    }
}
