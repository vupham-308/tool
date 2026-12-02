# Khung Viết Đáp Án — backend (API)

> Thuộc bộ **Hộp đồ nghề**: [README gốc](../../README.md) · tổng quan pdf-add-blank-space: [../README.md](../README.md)

Thả file PDF giáo trình vào, mỗi trang được nới rộng 1,5 lần: trang gốc giữ nguyên (dạng vector) bên trái, bên phải là khung kẻ dòng để viết đáp án. Kết quả tải về có tên `ten_file_co_cho_viet.pdf`.

- **Backend**: Spring Boot 3.5, Java 21, Apache PDFBox 3 — dựng file PDF trên máy chủ (`POST /api/answer-sheet`).
- **Giao diện**: React 19 + Vite trong frontend chung của bộ công cụ (`hub/frontend/src/answer-sheet/`, trang `/answer-sheet/`) —
  xem trước trang 1 ngay trong trình duyệt bằng pdf.js (kéo thanh trượt không phải gửi lại file).
- Thư mục này chỉ là API: file jar `answer-sheet.jar`, cổng 8020; gateway chuyển `/answer-sheet/api/**` vào đây.

```
D:\Kai\tool\pdf-add-blank-space\
├── backend\                             ← thư mục này (BE)
│   ├── pom.xml                          # Maven (chỉ backend)
│   ├── src/main/java/com/kai/answersheet/
│   │   ├── controller/AnswerSheetController.java   # POST /api/answer-sheet
│   │   ├── service/AnswerSheetService.java         # thuật toán dựng trang 1,5x + kẻ dòng
│   │   ├── model/LayoutSettings.java               # thông số + kiểm tra giới hạn
│   │   └── exception/                              # ApiException + ApiExceptionHandler (lỗi JSON)
│   ├── src/main/resources/application.properties
│   ├── Dockerfile, docker-compose.yml   # build context = thư mục này
│   └── deploy/                          # systemd
```

## API

`POST /api/answer-sheet` — `multipart/form-data`

| Trường | Mặc định | Giới hạn | Ý nghĩa |
|---|---|---|---|
| `file` | — | ≤ `MAX_UPLOAD` | File PDF |
| `gap` | 9.5 | 6–14 mm | Khoảng cách dòng |
| `margin` | 15 | 5–30 mm | Lề trên / dưới / phải |
| `inset` | 8 | 0–20 mm | Cách đường phân cách |

Trả về `application/pdf` kèm header `X-Page-Count`, `X-Page-Width`, `X-Page-Height`. Lỗi trả JSON `{"message": "..."}`.

Ví dụ: `curl -F file=@giao_trinh.pdf -F gap=9.5 http://localhost:8020/api/answer-sheet -o ket_qua.pdf`

`GET /api/health` → `{"status":"ok"}` (script deploy dùng để kiểm tra bản mới đã chạy).

## Chạy trên máy (dev)

Cần JDK 21 và Maven (IntelliJ có sẵn).

```bash
mvn spring-boot:run           # API :8020 (chạy trong pdf-add-blank-space/backend)
# giao diện: trong hub/frontend chạy npm run dev, mở http://localhost:5170/answer-sheet/ (proxy /answer-sheet/api sang :8020)
```

Build jar: `mvn clean package` → `target/answer-sheet.jar` (chạy: `java -jar target/answer-sheet.jar`).
Chạy test: `mvn test`.

## Deploy lên VPS

### Tự deploy bằng GitHub Actions (khuyên dùng)

Workflow [`.github/workflows/pdf-add-blank-space.yml`](../../.github/workflows/pdf-add-blank-space.yml) ở gốc repo chạy khi
push thay đổi trong `pdf-add-blank-space/` (bỏ qua file `.md`) hoặc bấm *Run workflow*: test + build jar trên GitHub → chép
lên VPS (`/home/ubuntu/app/answer-sheet`) → chạy `deploy/docker-compose.vps.yml` (image Java có sẵn, không build trên VPS)
→ kiểm tra `GET /api/health` → lỗi thì tự quay về bản trước.

- Chỉ cần secret `ORACLE_HOST`, `ORACLE_SSH_KEY` (đã có cho các workflow khác). Không có database, không cần mật khẩu.
- Tuỳ chọn (Variables): `MAX_UPLOAD` (100MB), `MAX_JOBS` (2), `ANSWER_SHEET_JAVA_OPTS`, `ANSWER_SHEET_APP_DIR`.
- Container `answer-sheet` chạy tay trước đây (cách A) được script tự gỡ ở lần deploy đầu (không có dữ liệu gì để giữ).

### Cách A — Docker từ mã nguồn (deploy tay)

Yêu cầu VPS: Docker + Docker Compose, ~1 GB RAM. Không cần cài Java/Node trên VPS.

```bash
# 1. Đưa thư mục pdf-add-blank-space lên VPS
git clone <repo-cua-ban> /opt/tool                 # nếu đã đẩy lên Git
# hoặc từ Windows (PowerShell):  scp -r D:\Kai\tool\pdf-add-blank-space user@IP_VPS:/opt/tool/
#   (bỏ qua thư mục target/ nếu có)

# 2. Build và chạy
cd /opt/tool/pdf-add-blank-space/backend
docker compose up -d --build

# 3. Kiểm tra
docker compose logs -f
curl -F file=@giao_trinh.pdf http://127.0.0.1:8020/api/answer-sheet -o /tmp/thu.pdf   # ra file PDF
```

Cập nhật phiên bản mới: chép/pull code mới rồi chạy lại `docker compose up -d --build` trong thư mục này.

Mặc định app chỉ nghe trên `127.0.0.1:8020` (8080 trên VPS đã thuộc ứng dụng khác), chỉ gateway gọi vào.

### Cách B — Không Docker (jar + systemd)

```bash
mvn clean package                         # trên máy Windows
scp target/answer-sheet.jar user@IP_VPS:/tmp/
```

Trên VPS làm theo hướng dẫn ở đầu file `deploy/answer-sheet.service`.

### Tên miền + HTTPS (nginx)

Trình duyệt không gọi thẳng service: nginx trên VPS phục vụ giao diện (file tĩnh của `hub/frontend`) và chuyển API qua
gateway. Cấu hình chung cho cả bộ công cụ: `gateway/deploy/nginx-host.conf`.

## Cấu hình (biến môi trường)

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `PORT` | 8020 | Cổng HTTP (trong Docker là 8080, ánh xạ ra 8020) |
| `MAX_UPLOAD` | 100MB | Kích thước file tối đa — nhớ chỉnh `client_max_body_size` của nginx tương ứng |
| `MAX_JOBS` | 2 | Số file xử lý cùng lúc; tăng nếu VPS mạnh |

File tải lên chỉ được lưu tạm trong lúc xử lý và bị xoá ngay sau đó.
