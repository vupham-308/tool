# Gateway — cổng vào chung của Hộp đồ nghề

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Mọi request **API** từ trình duyệt đi qua gateway trước khi tới service (giao diện là file tĩnh, nginx phục vụ thẳng):

- **Định tuyến** theo đường dẫn, bỏ tiền tố rồi chuyển tiếp (hỗ trợ WebSocket của Chuyển file).
- **Kiểm tra token một lần ở cửa** (JWT của user-service): token sai / hết hạn / giả mạo bị chặn ngay, đường dẫn bắt buộc
  đăng nhập mà không có token trả 401, API quản trị trả 403 nếu không phải ADMIN.
- **Giới hạn số request** theo người dùng (đã đăng nhập) hoặc theo IP.
- **Lỗi thống nhất** dạng `{"message": "..."}` (404 không có đường dẫn, 503 service đang tắt, 429 quá nhiều request).

Spring Boot 3.5, Spring Cloud Gateway (WebFlux / Reactor Netty), Java 21.

## Kiến trúc: kiểm tra hai lớp

```
Internet ─HTTPS─► nginx trên VPS (kaidz.xyz: giao diện + API; api.kaidz.xyz: chỉ API)
                    ├─ /, /admin/, /study-quiz/, /file-transfer/, /pdf-tools/  ─► file tĩnh (thư mục hub)
                    └─ API ─► GATEWAY 127.0.0.1:8000
                          lớp 1: kiểm tra JWT (chữ ký, hạn, iss), chặn đường dẫn cần đăng nhập, chặn API admin,
                                 giới hạn request — rồi chuyển NGUYÊN header Authorization vào service
                          ├─ /study-quiz/api/**          ─► 127.0.0.1:8010  study-quiz
                          ├─ /user-service/**            ─► 127.0.0.1:8002  user-service
                          ├─ /file-transfer/api/**, /ws    ─► 127.0.0.1:8030  file-transfer (WebSocket)
                          └─ /pdf-tools/api/v1/<công cụ> ─► 127.0.0.1:8050  Stirling-PDF (chỉ POST, chỉ các công cụ
                                                            trong PDF_TOOLS; bỏ header Authorization + Cookie)
                                 lớp 2 (ở từng service, không đổi): tự kiểm tra lại chữ ký token + PHÂN QUYỀN
                                 (chủ bộ thẻ, quyền chia sẻ, ...)
```

- Gateway **xác thực** (người này là ai, token còn hợp lệ không); service **phân quyền** (được làm việc này không) vì
  chỉ service có dữ liệu để quyết định. Service vẫn kiểm tra lại chữ ký (rất nhẹ, khoá công khai đã cache) nên không
  phải tin mù quáng gateway — kể cả khi có ai gọi thẳng được vào service.
- Gọi nội bộ giữa các service (vd. lấy JWKS của user-service) đi thẳng, không qua gateway.
- Gateway giữ nguyên `Host` của trình duyệt và các header `X-Forwarded-*` do nginx đặt (không tự thêm), nên service
  thấy đúng tên miền + `https`: WebSocket của Chuyển file qua được kiểm tra cùng nguồn gốc mà không cần `ALLOWED_ORIGINS`.
- Gateway lấy khoá công khai từ `GET /.well-known/jwks.json` của user-service một lần rồi cache, không gọi user-service
  mỗi request.

## Quy tắc truy cập

| Đường dẫn | Quy tắc |
|---|---|
| `/*/api/admin/**` (quy ước chung cho API quản trị của mọi service) | Chỉ role `ADMIN` (không token: 401, không phải ADMIN: 403) |
| `GET /gateway/api/admin/status` | API của chính gateway (ADMIN): kiểm tra song song từng service (HTTP) và Postgres (TCP), trả `up`, thời gian phản hồi, lý do lỗi — không trả địa chỉ. Tab **Hệ thống** ở `/admin/` dùng API này |
| `/file-transfer/api/files/s/**` | Công khai (link tải file chia sẻ) |
| `/study-quiz/api/sets/**`, `/file-transfer/api/files/**`, `/file-transfer/api/jobs/**`, `/user-service/api/me/**`, `/pdf-tools/api/**` | Bắt buộc đăng nhập |
| `/user-service/api/auth/**` | Công khai, **bỏ qua** header `Authorization` (làm mới token khi access token đã hết hạn) |
| Còn lại (chế độ khách, chuyển file P2P, `/api/config`, ...) | Công khai |

Có token ở bất kỳ đường dẫn nào (trừ `/user-service/api/auth/**`) thì token phải hợp lệ, sai là 401.
Đường dẫn không phải API (giao diện) không qua gateway; gọi thẳng vào gateway thì trả 404.

Thêm service mới: thêm một dòng ở `config/RoutesConfig.java` + địa chỉ ở `application.properties`; đường dẫn bắt buộc
đăng nhập / admin ở `config/SecurityConfig.java`; thêm `location` API của nó ở `deploy/nginx-host.conf`; giao diện thêm một
trang trong `hub/frontend`. API quản trị mới của mọi service nên đặt dưới `/api/admin/**` để
gateway tự chặn; giao diện quản trị chung ở `hub/frontend` (`/admin/`).

## Cấu trúc

```
gateway/
├── src/main/java/com/kai/gateway/
│   ├── config/RoutesConfig.java       bảng định tuyến
│   ├── config/SecurityConfig.java     kiểm tra JWT, quy tắc truy cập, lỗi 401/403 JSON
│   ├── config/AppProperties.java      cấu hình (địa chỉ service, JWKS, giới hạn request)
│   ├── filter/RateLimitFilter.java    giới hạn request (xô token, trong bộ nhớ)
│   └── exception/                     lỗi JSON (404, 503, 504, 500)
├── src/test/                          test với service giả + token ký bằng khoá RSA của test
├── deploy/
│   ├── docker-compose.vps.yml, deploy-runtime.sh   chạy trên VPS (mạng host, 127.0.0.1:8000)
│   ├── nginx-host.conf                2 khối server: kaidz.xyz (giao diện tĩnh + API) và api.kaidz.xyz (mọi request -> gateway)
│   ├── nginx-gateway-proxy.conf       đoạn proxy dùng chung (chép vào /etc/nginx/snippets/toolbox-gateway.conf)
│   └── .env.example                   danh sách biến môi trường
(workflow tự deploy: .github/workflows/gateway.yml ở gốc repo tool)
```

## Chạy trên máy

```bash
mvn spring-boot:run        # http://127.0.0.1:8000, health: http://127.0.0.1:8001/actuator/health
mvn test                   # 8 test: định tuyến, token, admin, công khai, lỗi JSON, giới hạn request
```

Cần các service đang chạy ở cổng mặc định (8002, 8010, 8020, 8030); service nào tắt thì gateway trả 503 cho đường dẫn đó.

## Deploy (GitHub Actions)

Workflow `.github/workflows/gateway.yml` (gốc repo `tool`) chạy khi push lên `main` có thay đổi trong `gateway/` (trừ `.md`)
hoặc bấm *Run workflow*:
test + build jar trên GitHub → chép lên VPS → chạy `docker compose` (image `eclipse-temurin:21-jre`, mạng host) →
kiểm tra `127.0.0.1:8001/actuator/health`; không được thì tự quay về bản trước.

**Mọi biến môi trường nạp từ GitHub**, không cần `.env` trên VPS. Secrets / Variables đặt **một lần cho cả repo `tool`** (Settings → Secrets and variables → Actions); bảng đầy đủ ở [README gốc](../README.md#deploy-tự-động-github-actions).

| Loại | Tên | Mặc định |
|---|---|---|
| Secret (bắt buộc) | `ORACLE_HOST`, `ORACLE_SSH_KEY` | |
| Secret | `ORACLE_USER`, `ORACLE_PORT` | `ubuntu`, `22` |
| Variable | `GATEWAY_APP_DIR` | `/home/ubuntu/app/gateway` |
| Variable | `AUTH_ISSUER` | `user-service` (khoá công khai lấy từ user-service ở `USER_SERVICE_PORT`) |
| Variable | `STUDY_QUIZ_PORT`, `USER_SERVICE_PORT`, `FILE_TRANSFER_PORT`, `JAPANESE_PORT`, `PDF_TOOLS_PORT` | `8010`, `8002`, `8030`, `8020`, `8050` (chỉ cổng; địa chỉ luôn là `127.0.0.1`) |
| Variable | `RATE_LIMIT_ENABLED`, `RATE_LIMIT_BURST`, `RATE_LIMIT_PER_SECOND` | `true`, `60`, `10` |
| Variable | `MAIL_SERVICE_PORT`, `POSTGRES_PORT`, `HEALTH_TIMEOUT` | `8040`, `5432`, `3s` (chỉ dùng cho kiểm tra sức khoẻ; mail-service không đi qua gateway) |
| Variable | `GATEWAY_PORT`, `GATEWAY_MANAGEMENT_PORT`, `GATEWAY_JAVA_OPTS` | `8000`, `8001`, `-XX:MaxRAMPercentage=60 -Dreactor.netty.http.server.accessLogEnabled=true` |

**Chuẩn bị VPS một lần:**

1. User deploy dùng được `docker` (`sudo usermod -aG docker ubuntu`, đăng nhập lại).
2. nginx trên VPS: làm theo đầu file `deploy/nginx-host.conf`: tạo thư mục `/var/www/toolbox` cho giao diện, chép
   `deploy/nginx-gateway-proxy.conf` vào `/etc/nginx/snippets/toolbox-gateway.conf`, dán 2 khối `kaidz.xyz` và `api.kaidz.xyz`
   vào cấu hình nginx hiện có (thay các khối cũ của 2 tên miền này). Giao diện do workflow `hub.yml` chép lên.
3. Cổng `127.0.0.1:8000` và `8001` còn trống.

Log từng request: `docker logs -f gateway`.

## Giới hạn hiện tại

- Giới hạn request giữ trong bộ nhớ của **một** gateway; chạy nhiều bản gateway cùng lúc thì cần kho chung (vd. Redis).
- Gateway không thu hồi được token ngay lập tức (giống các service): token đã cấp còn dùng được tới khi hết hạn
  (tối đa 15 phút); user-service chặn làm mới token của phiên đã bị thu hồi.
