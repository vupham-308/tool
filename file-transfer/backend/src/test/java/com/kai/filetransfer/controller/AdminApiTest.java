package com.kai.filetransfer.controller;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

import com.kai.filetransfer.service.FileService;

/** /api/admin/** is ADMIN only; the admin list does not leak download links; /api/files no longer has scope=all. */
// RANDOM_PORT: needs a real Tomcat because WebSocketConfig requires a ServerContainer (MockMvc still works)
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
        "spring.datasource.url=jdbc:h2:mem:ft-admin;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
})
@AutoConfigureMockMvc
class AdminApiTest {

    @Autowired
    MockMvc mvc;

    @MockitoBean
    FileService files;

    /** spring-security-test's jwt() does not run the app's "role" claim converter, so ROLE_* is granted directly. */
    private static RequestPostProcessor as(String role) {
        return jwt().jwt(j -> j.subject(UUID.randomUUID().toString()).claim("role", role).claim("email", "x@test.vn"))
                .authorities(new SimpleGrantedAuthority("ROLE_" + role));
    }

    @Test
    void adminApiNeedsAdminRole() throws Exception {
        when(files.all(any(Pageable.class))).thenReturn(new PageImpl<>(List.of()));

        mvc.perform(get("/api/admin/files")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/files").with(as("VERIFIED_USER"))).andExpect(status().isForbidden());
        mvc.perform(delete("/api/admin/files/" + UUID.randomUUID()).with(as("VERIFIED_USER"))).andExpect(status().isForbidden());
        verify(files, never()).adminDelete(any());

        mvc.perform(get("/api/admin/files?page=0&size=500").with(as("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.size").value(100))     // at most 100 per page
                .andExpect(jsonPath("$.total").value(0));
        UUID id = UUID.randomUUID();
        mvc.perform(delete("/api/admin/files/" + id).with(as("ADMIN"))).andExpect(status().isNoContent());
        verify(files).adminDelete(id);
    }

    @Test
    void storageOverviewIsAdminOnlyAndCachesTheBucketListing() throws Exception {
        when(files.enabled()).thenReturn(true);
        when(files.bucketName()).thenReturn("toolbox");
        when(files.bucketUsage(org.mockito.ArgumentMatchers.anyInt()))
                .thenReturn(new com.kai.filetransfer.client.R2Client.Usage(3, 3_000_000, 1, false));

        mvc.perform(get("/api/admin/storage")).andExpect(status().isUnauthorized());
        mvc.perform(get("/api/admin/storage").with(as("VERIFIED_USER"))).andExpect(status().isForbidden());

        mvc.perform(get("/api/admin/storage").with(as("ADMIN")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bucket").value("toolbox"))
                .andExpect(jsonPath("$.limitBytes").value(10L * 1024 * 1024 * 1024))
                .andExpect(jsonPath("$.r2.objects").value(3))
                .andExpect(jsonPath("$.r2.bytes").value(3_000_000))
                .andExpect(jsonPath("$.r2.pendingUploads").value(1))
                .andExpect(jsonPath("$.database.files").value(0))
                .andExpect(jsonPath("$.redis.status").value("off"));
        // Cached: listing the bucket again right away (even with refresh) is not repeated
        mvc.perform(get("/api/admin/storage?refresh=true").with(as("ADMIN"))).andExpect(status().isOk());
        verify(files, org.mockito.Mockito.times(1)).bucketUsage(org.mockito.ArgumentMatchers.anyInt());
    }

    @Test
    void userListIgnoresOldScopeParameter() throws Exception {
        when(files.mine(any())).thenReturn(List.of());
        when(files.usage(any())).thenReturn(new FileService.Usage(0, 100));
        mvc.perform(get("/api/files?scope=all").with(as("ADMIN"))).andExpect(status().isOk());
        verify(files, never()).all(any(Pageable.class));
        verify(files).mine(any());
    }
}
