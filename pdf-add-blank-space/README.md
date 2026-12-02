# Khung viết đáp án (answer-sheet)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Thả file PDF giáo trình vào: mỗi trang được nới rộng 1,5 lần, trang gốc giữ nguyên bên trái, bên phải là khung kẻ dòng
để viết đáp án. Không cần đăng nhập, không lưu file (xử lý xong là xoá).

| | |
|---|---|
| Đường dẫn công khai | giao diện `/answer-sheet/` (thư mục `hub`), API `/answer-sheet/api/answer-sheet` |
| Cổng trên VPS | `127.0.0.1:8020` |
| Database | không có |
| Cần có trước | không |
| Deploy | GitHub Actions [`.github/workflows/pdf-add-blank-space.yml`](../.github/workflows/pdf-add-blank-space.yml) (push thay đổi trong thư mục này). Tay: `docker compose up -d --build` trong `backend/` |

```
pdf-add-blank-space/
├── backend/   Spring Boot 3.5 (Java 21) + PDFBox — chi tiết: backend/README.md
└── deploy/    chạy trên VPS từ bản build sẵn (GitHub Actions): docker-compose.vps.yml, deploy-runtime.sh
```

Giao diện nằm ở `hub/frontend/src/answer-sheet/`. API, cấu hình, deploy: [backend/README.md](backend/README.md).
