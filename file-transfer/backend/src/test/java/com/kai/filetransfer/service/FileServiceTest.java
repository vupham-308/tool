package com.kai.filetransfer.service;

import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.api.Test;

class FileServiceTest {

    private static final long MB = 1024L * 1024;

    @Test
    void partSizeRespectsR2LimitsAndPreference() {
        assertEquals(16 * MB, FileService.partSizeFor(0, 16 * MB));
        assertEquals(16 * MB, FileService.partSizeFor(40 * MB, 16 * MB));
        assertEquals(5 * MB, FileService.partSizeFor(10 * MB, 1 * MB), "toi thieu 5 MB");
        // 500 GB: 16 MB x 10,000 parts is not enough -> grow the part size, rounded to MB
        long size = 500L * 1024 * MB;
        long part = FileService.partSizeFor(size, 16 * MB);
        assertEquals(0, part % MB);
        assertEquals(true, (size + part - 1) / part <= 10_000);
    }

    @Test
    void libraryPathsAreLimited() {
        java.util.function.Predicate<String> ok = p -> FileService.LIBRARY_PATH.matcher(p).matches();
        assertEquals(true, ok.test("japanese/choukai/index.json"));
        assertEquals(true, ok.test("japanese/choukai/26/A-01.mp3"));
        assertEquals(false, ok.test(""));
        assertEquals(false, ok.test("japanese/../files/x"));
        assertEquals(false, ok.test("japanese//x"));
        assertEquals(false, ok.test("/japanese/x"));
        assertEquals(false, ok.test("japanese/.hidden"));
        assertEquals(false, ok.test("japanese/a%2F..%2Fb"));
    }

    @Test
    void cleansNamesAndTypes() {
        assertEquals("a_b_c.txt", FileService.cleanName("a/b\\c.txt"));
        assertEquals("file", FileService.cleanName("  "));
        assertEquals("image/png", FileService.cleanType("image/png"));
        assertEquals("application/octet-stream", FileService.cleanType("text/html; charset=<script>"));
    }
}
