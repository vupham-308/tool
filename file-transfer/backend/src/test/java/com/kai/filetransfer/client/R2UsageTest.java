package com.kai.filetransfer.client;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import com.sun.net.httpserver.HttpServer;

/** Adding up the bucket: pages followed with the continuation token, unfinished uploads counted, page limit. */
class R2UsageTest {

    HttpServer server;
    final List<String> queries = new ArrayList<>();

    @BeforeEach
    void start() throws Exception {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", ex -> {
            String q = ex.getRequestURI().getRawQuery();
            queries.add(ex.getRequestURI().getPath() + "?" + q);
            String body;
            if (q.contains("uploads")) {
                body = "<ListMultipartUploadsResult><Upload><Key>a</Key></Upload><Upload><Key>b</Key></Upload></ListMultipartUploadsResult>";
            } else if (!q.contains("continuation-token")) {
                body = "<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>t&amp;1</NextContinuationToken>"
                        + "<Contents><Key>x</Key><Size>100</Size></Contents><Contents><Key>y</Key><Size>250</Size></Contents></ListBucketResult>";
            } else {
                body = "<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>z</Key><Size>50</Size></Contents></ListBucketResult>";
            }
            byte[] b = body.getBytes(StandardCharsets.UTF_8);
            ex.sendResponseHeaders(200, b.length);
            try (OutputStream out = ex.getResponseBody()) {
                out.write(b);
            }
        });
        server.start();
    }

    @AfterEach
    void stop() {
        server.stop(0);
    }

    private R2Client client() {
        return new R2Client("http://127.0.0.1:" + server.getAddress().getPort(), "bkt", "key", "secret");
    }

    @Test
    void addsEveryPage() {
        R2Client.Usage u = client().usage(10);
        assertEquals(3, u.objects());
        assertEquals(400, u.bytes());
        assertEquals(2, u.pendingUploads());
        assertFalse(u.truncated());
        assertTrue(queries.get(0).startsWith("/bkt?"));
        // The token is unescaped from XML and sent back encoded
        assertTrue(queries.get(1).contains("continuation-token=t%261"), queries.get(1));
    }

    @Test
    void stopsAtThePageLimit() {
        R2Client.Usage u = client().usage(1);
        assertEquals(2, u.objects());
        assertTrue(u.truncated());
    }
}
