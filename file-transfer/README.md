# Chuyển file (file-transfer)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Gửi nhiều file giữa máy tính và điện thoại bằng QR / link / mã 6 số: đi thẳng giữa hai máy (WebRTC) khi được, mã hoá
đầu cuối; tài khoản đã xác minh còn có **kho lưu trữ trên Cloudflare R2** (link chia sẻ, thời gian lưu tuỳ chọn).

| | |
|---|---|
| Đường dẫn công khai | giao diện `/file-transfer/` (thư mục `hub`), API `/file-transfer/api/**`, WebSocket `/file-transfer/ws` |
| Cổng trên VPS | `127.0.0.1:8084` |
| Database | PostgreSQL chung, database + tài khoản `filetransfer` (bảng `stored_files`) |
| Cần có trước | `postgres`, `user-service` (kiểm tra token), Cloudflare R2 (tuỳ chọn) |
| Deploy | Tay: `docker compose up -d --build` trong `backend/` (chưa có workflow) |

```
file-transfer/
└── backend/   Spring Boot 3.5 (Java 21): API, WebSocket chuyển tiếp, kho R2 — chi tiết: backend/README.md
```

Giao diện nằm ở `hub/frontend/src/file-transfer/`. Giao thức, cài R2, cấu hình, deploy: [backend/README.md](backend/README.md).
