# Hộp đồ nghề (toolbox)

Bộ công cụ web nhỏ chạy trên một VPS (Oracle, Ubuntu), gom trong **một repo**. Mỗi thư mục là một phần độc lập, có
README riêng; file này là bản đồ chung: kiến trúc, cổng, thứ tự cài đặt, và toàn bộ secret / variable của GitHub Actions.

| Công cụ | Đường dẫn | Làm gì |
|---|---|---|
| Trang chủ | `/` | Lối vào 4 công cụ, đăng nhập |
| Khung viết đáp án | `/answer-sheet/` | Thêm khung kẻ dòng bên phải mỗi trang PDF |
| Thẻ ôn tập | `/study-quiz/` | Học thẻ Key – Đáp án, trắc nghiệm; lưu tiến độ, chia sẻ bộ |
| Chuyển file | `/file-transfer/` | Gửi file giữa các máy (P2P mã hoá đầu cuối), kho lưu trữ R2 |
| Edit file | `/pdf-tools/` | Sửa trang PDF, nén, OCR, chuyển đổi PDF ↔ Office/ảnh/ebook/web, mật khẩu, đóng dấu (máy xử lý: Stirling-PDF, cần đăng nhập) |
| Tài khoản của tôi | `/account/` | Đổi tên hiển thị, đổi mật khẩu, đăng xuất thiết bị khác |
| Quản trị | `/admin/` | Tài khoản, phiên đăng nhập, số liệu (chỉ ADMIN) |

## Kiến trúc

```
Trình duyệt ─HTTPS─► nginx trên VPS: kaidz.xyz (giao diện + API cùng tên miền), api.kaidz.xyz (chỉ API)
                      ├─ /, /admin/, /answer-sheet/, /study-quiz/, /file-transfer/, /pdf-tools/ ─► file tĩnh /var/www/toolbox/current  (hub)
                      └─ API ─► gateway 127.0.0.1:8000  (kiểm tra JWT, chặn API admin, giới hạn request)
                                 ├─ /answer-sheet/api/**          ─► answer-sheet   127.0.0.1:8020
                                 ├─ /study-quiz/api/**            ─► study-quiz     127.0.0.1:8010 ─┐
                                 ├─ /user-service/**              ─► user-service   127.0.0.1:8002 ─┼─► postgres (mạng chung)
                                 ├─ /file-transfer/api/**, /ws    ─► file-transfer  127.0.0.1:8030 ─┘
                                 └─ /pdf-tools/api/v1/<công cụ>   ─► Stirling-PDF   127.0.0.1:8050  (chỉ các công cụ đã chọn)
```

- **Giao diện** là một dự án Vite duy nhất (`hub/frontend`), build ra file tĩnh; nginx phục vụ thẳng, không qua gateway.
- **Đăng nhập**: user-service cấp JWT (RS256); gateway và từng service tự kiểm tra chữ ký bằng khoá công khai
  (`/.well-known/jwks.json`), không gọi user-service mỗi request. Gateway xác thực, service phân quyền.
- **Database**: một PostgreSQL chung, mỗi service một database + tài khoản riêng. Bảng do Hibernate tự tạo
  (`ddl-auto=update`). Service chỉ cấu hình được `DB_HOST` / `DB_PORT` (mặc định container `postgres`).
- Mọi container nối với nhau qua một mạng Docker dùng chung (tên đặt bằng `SHARED_NETWORK`; script deploy tự lấy tên mạng của container `postgres` đang chạy, VPS mới thì tạo mạng `toolbox`); mọi cổng chỉ mở trên `127.0.0.1`, ra ngoài chỉ có nginx (80/443).

## Thư mục

| Thư mục | Là gì | Công nghệ | Cổng VPS | Deploy | README |
|---|---|---|---|---|---|
| `hub/` | Toàn bộ giao diện (5 trang) | Vite, React 19 | — (file tĩnh) | GitHub Actions `hub.yml` | [hub/README.md](hub/README.md) |
| `gateway/` | Cổng vào chung cho API | Spring Cloud Gateway | 8000, 8001 (health) | GitHub Actions `gateway.yml` | [gateway/README.md](gateway/README.md) |
| `user-service/` | Tài khoản, đăng nhập, phiên, JWT | Spring Boot 3.5 | 8002 | GitHub Actions `user-service.yml` | [user-service/README.md](user-service/README.md) |
| `study-quiz/` | API Thẻ ôn tập | Spring Boot 3.5 | 8010 | GitHub Actions `study-quiz.yml` | [study-quiz/README.md](study-quiz/README.md) |
| `file-transfer/` | API + WebSocket Chuyển file, kho R2 | Spring Boot 3.5 | 8030 | GitHub Actions `file-transfer.yml` | [file-transfer/README.md](file-transfer/README.md) |
| `mail-service/` | Gửi email qua Brevo cho các service khác (nội bộ) | Spring Boot 3.5 | 8040 (127.0.0.1, không qua gateway) | GitHub Actions `mail-service.yml` | [mail-service/README.md](mail-service/README.md) |
| `pdf-add-blank-space/` | API Khung viết đáp án | Spring Boot 3.5, PDFBox | 8020 | GitHub Actions `pdf-add-blank-space.yml` | [pdf-add-blank-space/README.md](pdf-add-blank-space/README.md) |
| `stirling-pdf/` | Máy xử lý PDF cho trang Edit file (chỉ API, giao diện gốc bị ẩn) | Stirling-PDF (Docker) | 8050 | Tay, một lần | [stirling-pdf/README.md](stirling-pdf/README.md) |
| `redis/` | Redis dùng chung: mã OTP đổi mật khẩu, giới hạn gửi mã | Docker | — (chỉ trong mạng Docker) | Tay, một lần | [redis/README.md](redis/README.md) |
| `postgres/` | PostgreSQL 17 dùng chung | Docker | 5432 (127.0.0.1) | Tay, một lần | [postgres/README.md](postgres/README.md) |
| `.github/workflows/` | 7 workflow deploy | GitHub Actions | | | mục [Deploy tự động](#deploy-tự-động-github-actions) |

Java 21, Node 22. Mỗi backend theo MVC: `controller → service → repository → model`, `dto`, `exception`, `config`.

## Quy ước chung

- Lỗi API luôn là JSON `{"message": "..."}` (tiếng Anh); giao diện tiếng Việt.
- API quản trị của mọi service nằm dưới `/api/admin/**`: gateway chặn nếu không phải ADMIN, service chặn lần nữa.
- Mỗi người chỉ xem được dữ liệu của mình (chia sẻ có chủ đích ở Thẻ ôn tập); trang quản trị thấy số liệu quản lý, và **xem (chỉ xem)** được mọi bộ câu hỏi của người dùng — không sửa, không xoá, không thấy tiến độ học của từng người.
- Tên file, định danh và ghi chú trong code bằng tiếng Anh; README bằng tiếng Việt.
- Không có đăng ký: mọi tài khoản do ADMIN tạo.

## Cài lên VPS lần đầu (theo thứ tự)

1. **Docker** cho user `ubuntu`: `sudo usermod -aG docker ubuntu` (đăng nhập lại). `cron` cho sao lưu:
   `sudo apt install -y cron`.
2. **PostgreSQL** — [postgres/README.md](postgres/README.md): chạy container, tạo 3 database + tài khoản, lịch sao lưu.
   Ghi lại 4 mật khẩu.
3. **Secrets / Variables trên GitHub** cho repo này (bảng bên dưới).
4. **user-service** — push (hoặc *Run workflow* `user-service.yml`). Lần đầu cần `ADMIN_EMAIL`, `ADMIN_PASSWORD`.
5. **study-quiz** — *Run workflow* `study-quiz.yml`.
6. **file-transfer** — *Run workflow* `file-transfer.yml`. **answer-sheet** — *Run workflow* `pdf-add-blank-space.yml`.
7. **Redis** (khi bật email) — [redis/README.md](redis/README.md): chạy một lần, ghi lại mật khẩu vào secret `REDIS_PASSWORD`.
   **mail-service** (khi cần gửi email) — tạo API key Brevo, đặt secret `MAIL_CLIENTS` + `BREVO_API_KEY`, *Run workflow*
   `mail-service.yml` (xem [mail-service/README.md](mail-service/README.md)).
8. **gateway** — *Run workflow* `gateway.yml`. **Stirling-PDF** (trang Edit file) — [stirling-pdf/README.md](stirling-pdf/README.md): chạy một lần.
9. **Giao diện + nginx** — `sudo mkdir -p /var/www/toolbox && sudo chown ubuntu: /var/www/toolbox`, *Run workflow*
   `hub.yml`, rồi thêm 2 khối `kaidz.xyz` và `api.kaidz.xyz` trong [gateway/deploy/nginx-host.conf](gateway/deploy/nginx-host.conf)
   vào cấu hình nginx của VPS (chứng chỉ `/etc/nginx/ssl/kaidz.crt` có sẵn).
10. Mở trang chủ, đăng nhập ADMIN, vào `/admin/`. Xoá secret `ADMIN_PASSWORD`.

Lần sau chỉ cần push: workflow nào có thư mục thay đổi thì chạy workflow đó.

## Deploy tự động (GitHub Actions)

7 workflow ở `.github/workflows/`, mỗi cái chỉ chạy khi thư mục của nó thay đổi (bỏ qua file `.md`) hoặc khi bấm
*Run workflow*. Mỗi lần: test + build trên GitHub → chép bản build lên VPS → chạy → kiểm tra → lỗi thì tự quay về bản trước.

| Workflow | Chạy khi đổi | Đích trên VPS |
|---|---|---|
| `hub.yml` | `hub/**` | `/var/www/toolbox/releases/…` + link `current` |
| `gateway.yml` | `gateway/**` | `/home/ubuntu/app/gateway` (docker compose, mạng host) |
| `user-service.yml` | `user-service/**` | `/home/ubuntu/app/user-service` (docker compose) |
| `study-quiz.yml` | `study-quiz/**` | `/home/ubuntu/app/study-quiz` (docker compose) |
| `file-transfer.yml` | `file-transfer/**` | `/home/ubuntu/app/file-transfer` (docker compose) |
| `mail-service.yml` | `mail-service/**` | `/home/ubuntu/app/mail-service` (docker compose) |
| `pdf-add-blank-space.yml` | `pdf-add-blank-space/**` | `/home/ubuntu/app/answer-sheet` (docker compose) |

Mọi biến nạp từ **Settings → Secrets and variables → Actions** của repo này, không có file `.env` trên VPS
(workflow gửi qua SSH dạng base64, chỉ giải ra trong phiên deploy). Variable bỏ trống = dùng mặc định.

**Secrets**

| Secret | Bắt buộc | Dùng bởi | Ghi chú |
|---|---|---|---|
| `ORACLE_HOST` | ✓ | tất cả | IP / tên miền VPS |
| `ORACLE_SSH_KEY` | ✓ | tất cả | Toàn bộ khoá SSH riêng (kể cả dòng BEGIN / END) |
| `ORACLE_USER`, `ORACLE_PORT` | | tất cả | `ubuntu`, `22` |
| `USER_SERVICE_DB_PASSWORD` | ✓ | user-service | Mật khẩu tài khoản `users` trong PostgreSQL |
| `STUDY_QUIZ_DB_PASSWORD` | ✓ | study-quiz | Mật khẩu tài khoản `flashcard` |
| `FILE_TRANSFER_DB_PASSWORD` | ✓ | file-transfer | Mật khẩu tài khoản `filetransfer` |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | | file-transfer | Kho Cloudflare R2; bỏ trống = tắt kho (mọi người gửi P2P) |
| `TURN_CREDENTIAL` | | file-transfer | Mật khẩu máy chủ TURN (nếu dùng) |
| `MAIL_CLIENTS` | ✓ (mail-service) | mail-service | Service được gửi mail và key của chúng: `user-service=KEY,study-quiz=KEY` |
| `BREVO_API_KEY` | | mail-service | API key Brevo; bỏ trống = chỉ ghi log, không gửi |
| `MAIL_API_KEY` | | user-service | Key của user-service trong `MAIL_CLIENTS` (email chào mừng, mã OTP đổi mật khẩu); bỏ trống = không gửi, đổi mật khẩu không cần mã |
| `REDIS_PASSWORD` | khi có `MAIL_API_KEY` | user-service | Mật khẩu Redis dùng chung (tạo khi cài `redis/`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | lần đầu | user-service | ADMIN đầu tiên; chỉ dùng khi chưa có ADMIN nào |

**Variables**

| Variable | Mặc định | Dùng bởi |
|---|---|---|
| `DB_HOST`, `DB_PORT` | `postgres`, `5432` | user-service, study-quiz, file-transfer |
| `AUTH_ISSUER` | `user-service` | gateway, study-quiz, file-transfer (phải trùng `JWT_ISSUER`) |
| `JWT_ISSUER`, `JWT_ACCESS_TTL` | `user-service`, `15m` | user-service |
| `SESSION_IDLE_TTL`, `SESSION_MAX_AGE`, `MAX_SESSIONS_PER_USER` | `30d`, `90d`, `20` | user-service |
| `MAX_LOGIN_FAILS`, `LOGIN_FAIL_WINDOW`, `ADMIN_NAME`, `CORS_ORIGINS` | `10`, `15m`, Quản trị viên, trống | user-service |
| `AUTH_JWKS_URL`, `AUTH_PUBLIC_URL` | `http://user-service:8080/.well-known/jwks.json`, `/user-service` | study-quiz, file-transfer |
| `MAX_SETS_PER_USER`, `MAX_QUESTIONS_PER_SET`, `MAX_OPTIONS`, `MAX_PROGRESS_BATCH`, `MAX_ROUNDS_PER_SET`, `MAX_SHARES_PER_SET` | 500, 2000, 20, 500, 50, 100 | study-quiz |
| `R2_BUCKET`, `R2_ENDPOINT`, `TEMP_TTL`, `MAX_RETENTION`, `USER_QUOTA` | trống, trống, `5m`, `90d`, `20GB` | file-transfer |
| `MAX_TRANSFER`, `MAX_FILES`, `RELAY_QUOTA`, `MAX_ROOMS`, `MAX_ROOMS_PER_IP` | `100MB`, 200, `50MB`, 1000, 10 | file-transfer |
| `ALLOWED_ORIGINS`, `STUN_URLS`, `TURN_URL`, `TURN_USERNAME` | trống, STUN của Google, trống, trống | file-transfer |
| `ANSWER_SHEET_PORT`, `STUDY_QUIZ_PORT`, `USER_SERVICE_PORT`, `FILE_TRANSFER_PORT`, `PDF_TOOLS_PORT` | 8020, 8010, 8002, 8030, 8050 | gateway |
| `RATE_LIMIT_ENABLED`, `RATE_LIMIT_BURST`, `RATE_LIMIT_PER_SECOND` | `true`, 60, 10 | gateway |
| `GATEWAY_PORT`, `GATEWAY_MANAGEMENT_PORT` | 8000, 8001 | gateway |
| `GATEWAY_JAVA_OPTS`, `USER_SERVICE_JAVA_OPTS`, `STUDY_QUIZ_JAVA_OPTS`, `FILE_TRANSFER_JAVA_OPTS`, `MAIL_SERVICE_JAVA_OPTS` | (mặc định riêng từng service) | từng service |
| `GATEWAY_APP_DIR`, `USER_SERVICE_APP_DIR`, `STUDY_QUIZ_APP_DIR`, `FILE_TRANSFER_APP_DIR`, `MAIL_SERVICE_APP_DIR` | `/home/ubuntu/app/<service>` | từng service |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME`, `MAIL_ALLOWED_SENDERS`, `MAIL_BRAND_NAME`, `MAIL_BRAND_URL` | `no-reply@kaidz.xyz`, Hộp đồ nghề, trống, Hộp đồ nghề, `https://kaidz.xyz` | mail-service |
| `MAIL_PER_CLIENT_PER_HOUR`, `MAIL_MAX_RECIPIENTS`, `MAIL_MAX_ATTACHMENT_BYTES`, `MAIL_DRY_RUN` | 300, 50, 5 MB, `false` | mail-service |
| `MAX_UPLOAD`, `MAX_JOBS`, `ANSWER_SHEET_JAVA_OPTS`, `ANSWER_SHEET_APP_DIR` | `100MB`, 2, mặc định, `/home/ubuntu/app/answer-sheet` | answer-sheet (pdf-add-blank-space) |
| `WEB_ROOT` | `/var/www/toolbox` | hub |

## Chạy trên máy

```powershell
# Giao diện (http://localhost:5170): proxy API thẳng tới backend ở cổng mặc định
cd hub\frontend; npm install; npm run dev

# Một backend (vd. study-quiz :8010) — cần PostgreSQL: nối PostgreSQL trên VPS qua SSH tunnel
ssh -N -L 5432:127.0.0.1:5432 ubuntu@<IP-VPS> -i <khoá SSH>      # cửa sổ riêng
cd study-quiz\backend; $env:DB_HOST="localhost"; $env:DB_PASSWORD="<mật khẩu flashcard>"; mvn spring-boot:run
```

Đi qua gateway như trên VPS: chạy thêm `gateway` (`mvn spring-boot:run`, cổng 8000) rồi
`$env:GATEWAY_URL="http://127.0.0.1:8000"; npm run dev` trong `hub/frontend`.

Test: `mvn test` trong từng backend (dùng H2 trong bộ nhớ, không cần PostgreSQL), `npm test` trong `hub/frontend`.

## Sao lưu

PostgreSQL tự sao lưu mỗi ngày 03:30 UTC vào `~/backups/postgres` (giữ 14 ngày) — xem [postgres/README.md](postgres/README.md).
Ngoài database, cần giữ: **khoá ký JWT** (volume Docker `user-service-jwtkeys`, mất thì mọi người phải đăng nhập lại) và
**khoá SSH** của VPS.
