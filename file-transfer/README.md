# Chuyển file (file-transfer)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Gửi nhiều file giữa máy tính và điện thoại bằng QR / link / mã 6 số: đi thẳng giữa hai máy (WebRTC) khi được, mã hoá
đầu cuối; tài khoản đã xác minh còn có **kho lưu trữ trên Cloudflare R2** (link chia sẻ, thời gian lưu tuỳ chọn).

| | |
|---|---|
| Đường dẫn công khai | giao diện `/file-transfer/` (thư mục `hub`), API `/file-transfer/api/**`, WebSocket `/file-transfer/ws` |
| Cổng trên VPS | `127.0.0.1:8030` |
| Database | PostgreSQL chung, database + tài khoản `filetransfer` (bảng `stored_files`) |
| Cần có trước | `postgres`, `user-service` (kiểm tra token), Cloudflare R2 (tuỳ chọn) |
| Deploy | GitHub Actions [`.github/workflows/file-transfer.yml`](../.github/workflows/file-transfer.yml): push thay đổi trong `file-transfer/` (hoặc *Run workflow*) → test + build jar → chạy `deploy/docker-compose.vps.yml` trên VPS, lỗi thì quay về bản trước. Tay: `docker compose up -d --build` trong `backend/` |

```
file-transfer/
├── backend/   Spring Boot 3.5 (Java 21): API, WebSocket chuyển tiếp, kho R2 — chi tiết: backend/README.md
└── deploy/    chạy trên VPS từ bản build sẵn (GitHub Actions): docker-compose.vps.yml, deploy-runtime.sh
```

Giao diện nằm ở `hub/frontend/src/file-transfer/`. Giao thức, cài R2, cấu hình, deploy: [backend/README.md](backend/README.md).
