# User Service

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Tài khoản dùng chung cho mọi công cụ: đăng nhập, phiên đăng nhập (nhiều thiết bị), cấp **JWT** để các service khác tự
kiểm tra. Không có đăng ký: ADMIN tạo tài khoản (trang `/admin/`).

| | |
|---|---|
| Đường dẫn công khai | `/user-service/**` (qua gateway) |
| Cổng trên VPS | `127.0.0.1:8002`; service khác gọi `http://user-service:8080` qua mạng Docker dùng chung |
| Database | PostgreSQL chung, database + tài khoản `users` |
| Cần có trước | `postgres` |
| Deploy | GitHub Actions `.github/workflows/user-service.yml` (khi `user-service/` thay đổi) |
| Secrets | `USER_SERVICE_DB_PASSWORD`; lần đầu `ADMIN_EMAIL`, `ADMIN_PASSWORD` |

```
user-service/
├── backend/                     Spring Boot 3.5 (Java 21) — chi tiết API, bảng, token: backend/README.md
└── deploy/
    ├── docker-compose.vps.yml   chạy trên VPS (jar + image Java có sẵn)
    └── deploy-runtime.sh        chạy bản mới, chép khoá JWT cũ (lần đầu), kiểm tra /api/health
```

Chạy trên máy, test, cấu hình, deploy tay: [backend/README.md](backend/README.md).

**Khoá ký JWT** nằm ở volume Docker `user-service-jwtkeys` trên VPS; deploy không bao giờ thay. Hãy sao lưu nó:
mất khoá thì mọi người phải đăng nhập lại.
