# User Service — danh sách user dùng chung

> Thuộc bộ **Hộp đồ nghề**: [README gốc](../../README.md) · tổng quan user-service: [../README.md](../README.md)

Service backend độc lập (Spring Boot 3.5, Java 21, PostgreSQL) giữ **bảng `users` của toàn hệ thống** với 3 vai trò, quản lý **phiên đăng nhập** (bảng `sessions`), và cấp **access token JWT + refresh token** để các tool khác (answer-sheet, study-quiz, file-transfer…) biết ai đang dùng.

Không có tự đăng ký: user do ADMIN tạo (`POST /api/admin/users`); ADMIN đầu tiên tạo từ biến môi trường.

| Role | Ý nghĩa |
|---|---|
| `ADMIN` | Quản trị: xem, tạo, sửa, khoá, xoá user, đổi role |
| `VERIFIED_USER` | User đã được ADMIN xác minh; các tool có thể mở thêm tính năng cho nhóm này |
| `USER` | Mặc định khi ADMIN tạo user mà không chọn role |

```
D:\Kai\tool\user-service\backend\
├── pom.xml
├── src/main/java/com/kai/users/
│   ├── controller/                            # AuthController, MeController, AdminUserController,
│   │                                          #   AdminSessionController, PublicController (JWKS, health)
│   ├── service/UserService.java               # quy tắc: email, mật khẩu, luôn còn ADMIN
│   ├── service/SessionService.java            # tạo phiên, xoay vòng refresh token, phát hiện token bị lộ, thu hồi
│   ├── service/TokenService.java              # cấp access token JWT RS256 (15 phút)
│   ├── service/AdminBootstrap.java            # tạo ADMIN đầu tiên từ biến môi trường
│   ├── repository/                            # UserRepository, UserSessionRepository (Spring Data JPA)
│   ├── model/User.java, Role.java, UserSession.java   # entity bảng users, sessions
│   ├── dto/request, dto/response/             # JSON vào / ra (LoginRequest, TokenResponse, UserResponse, ...)
│   ├── exception/                             # ApiException + ApiExceptionHandler
│   ├── security/PemKeys.java, JwtKeys.java    # khoá RSA ký JWT (tự tạo lần đầu, lưu file)
│   ├── security/UserJwtConverter.java         # mỗi request: phiên còn hiệu lực? user còn mở? quyền đổi chưa?
│   ├── security/LoginThrottle.java            # chống dò mật khẩu
│   ├── config/SecurityConfig.java             # phân quyền URL, CORS, lỗi 401/403 dạng JSON
│   └── util/UuidV8.java, DeviceNames.java     # id UUIDv8 theo thời gian; đoán tên thiết bị từ User-Agent
├── src/main/resources/
│   └── application.properties                 # bảng users, sessions do Hibernate tự tạo từ entity (ddl-auto=update)
├── src/test/...                               # test id, khoá, chống dò, token, và cả luồng API trên H2
├── Dockerfile, docker-compose.yml, .env.example  # dùng PostgreSQL chung (thư mục postgres)
└── deploy/                                    # nginx, systemd
```

## Bảng `users`

| Cột | Kiểu | Ghi chú |
|---|---|---|
| `id` | uuid, khoá chính | **UUIDv8** do ứng dụng tạo (xem dưới); là `sub` trong JWT, các tool khác lưu id này để gắn dữ liệu với user |
| `email` | varchar(254), unique | Luôn lưu chữ thường (có ràng buộc `check`) |
| `display_name` | varchar(100) | |
| `password_hash` | varchar(100) | BCrypt |
| `role` | varchar(20) | `ADMIN` / `VERIFIED_USER` / `USER` (có ràng buộc `check`), mặc định `USER` |
| `enabled` | boolean | `false` = bị khoá, không đăng nhập được |
| `token_version` | integer | Tăng khi đổi role / mật khẩu / khoá → access token cũ bị từ chối tại user-service (claim `ver`) |
| `created_at`, `updated_at`, `last_login_at` | timestamptz | |

**Id dạng UUIDv8.** RFC 9562 để phiên bản 8 cho mỗi hệ thống tự định nghĩa bố cục bit. Service này dùng:

```
 48 bit thời điểm Unix (ms) │ 4 bit version = 8 │ 12 bit bộ đếm trong cùng 1 ms │ 2 bit variant │ 62 bit ngẫu nhiên
 vd. 01a1b6a2-fe5f-8622-8157-3dda8e824257
```

Id sinh sau luôn lớn hơn id sinh trước (kể cả khi tạo hơn 4.096 id trong 1 ms hoặc đồng hồ bị chỉnh lùi), nên `ORDER BY id` trên PostgreSQL ra đúng thứ tự tạo và index khoá chính ghi tuần tự. 62 bit ngẫu nhiên giúp không đoán được id của người khác. Lấy thời điểm tạo từ id: `UuidV8.timestamp(id)`. Cột vẫn là kiểu `uuid` chuẩn nên mọi thư viện đọc được bình thường.

## Bảng `sessions` (phiên đăng nhập)

Mỗi lần đăng nhập là một dòng; xoá user thì phiên của user đó tự xoá theo (`on delete cascade`).

| Cột | Ghi chú |
|---|---|
| `id` | UUIDv8; cũng là claim `sid` trong access token |
| `user_id` | khoá ngoại tới `users.id` |
| `refresh_hash`, `prev_refresh_hash`, `rotated_at` | SHA-256 phần bí mật của refresh token hiện tại và token ngay trước đó. **Không lưu token gốc**: lộ DB cũng không dùng được |
| `device_name`, `user_agent`, `ip` | `deviceName` gửi lúc đăng nhập, hoặc đoán từ User-Agent (vd. "iPhone · Safari"); IP lần dùng gần nhất |
| `created_at`, `last_used_at`, `expires_at` | Hết hạn nếu 30 ngày không làm mới; mỗi lần làm mới kéo dài thêm, tối đa 90 ngày kể từ lúc đăng nhập |
| `revoked_at`, `revoked_reason` | `logout`, `user` (tự đăng xuất thiết bị), `admin`, `password`, `disabled`, `reuse` (token bị lộ), `limit` (quá số phiên) |

Mỗi user tối đa 20 phiên; đăng nhập thêm thì phiên lâu không dùng nhất bị đóng. Phiên đã thu hồi / hết hạn được giữ 30 ngày để tra cứu, sau đó tự xoá (3:17 sáng mỗi ngày).

Bảng, cột, index và ràng buộc (email viết thường, `on delete cascade`) khai báo ngay trên entity `User`, `UserSession`; Hibernate tự tạo / thêm khi khởi động (`DDL_AUTO=update`). Thêm cột: thêm field vào entity. Hibernate **không** tự xoá, đổi tên hay đổi kiểu cột: việc đó phải chạy SQL tay.

## API

Mọi lỗi trả JSON `{"message": "..."}` (lỗi kiểm tra dữ liệu có thêm `"errors": {"field": "..."}`). Gọi API cần đăng nhập bằng header `Authorization: Bearer <accessToken>`.

| Method + đường dẫn | Ai gọi | Mô tả |
|---|---|---|
| `POST /api/auth/login` | ai cũng được | `{email, password, deviceName?}` → token (xem dưới) |
| `POST /api/auth/refresh` | ai cũng được | `{refreshToken}` (hoặc cookie, xem dưới) → access token + refresh token **mới** (token cũ hết dùng) |
| `POST /api/auth/logout` | ai cũng được | `{refreshToken}` (hoặc cookie) → 204, đóng phiên đó (dùng được cả khi access token đã hết hạn) |
| `GET /api/me` | đã đăng nhập | Thông tin của mình |
| `PATCH /api/me` | đã đăng nhập | `{displayName}` |
| `POST /api/me/password` | đã đăng nhập | `{currentPassword, newPassword}`. **Có gửi email** (`MAIL_API_KEY`): kiểm tra mật khẩu hiện tại, gửi **mã 6 số** qua email (hạn 5 phút) → 202 `{otpRequired: true, requestId, expiresAt, maskedEmail, resendAfterSeconds}`; gọi lại = gửi mã mới (mã cũ hết hiệu lực), tối đa 1 mã / 60 giây, 5 mã / giờ (429). **Không gửi email** (chạy trên máy): đổi ngay → 204 |
| `POST /api/me/password/confirm` | đã đăng nhập | `{requestId, code}` → 204 đã đổi; 400 sai mã (“N attempts left”); 410 hết hạn / sai 5 lần (xin mã mới). Đổi xong: các thiết bị khác bị đăng xuất; phiên này giữ lại, gọi `refresh` để lấy access token mới |
| `GET /api/me/sessions` | đã đăng nhập | Các thiết bị đang đăng nhập, có đánh dấu `current` |
| `GET /api/users/exists?email=` | đã đăng nhập | 204 nếu email có tài khoản, 404 nếu không (không trả thông tin gì khác). study-quiz gọi trước khi chia sẻ |
| `DELETE /api/me/sessions/{id}` | đã đăng nhập | Đăng xuất một thiết bị của mình |
| `DELETE /api/me/sessions` | đã đăng nhập | Đăng xuất mọi thiết bị **khác** |
| `GET /api/admin/users?q=&role=&page=0&size=20` | ADMIN | Tìm theo email/tên, lọc theo role, mới nhất trước → `{items, total, page, size}` |
| `GET /api/admin/users/{id}` | ADMIN | |
| `POST /api/admin/users` | ADMIN | `{email, password, displayName, role?, sendEmail?}` → 201: user + `welcomeEmail` (`QUEUED` gửi email chào mừng kèm mật khẩu dạng chữ qua mail-service, `DISABLED` chưa đặt `MAIL_API_KEY`, `SKIPPED` khi `sendEmail: false`). Gửi ở nền: lỗi gửi mail không làm hỏng việc tạo tài khoản |
| `PATCH /api/admin/users/{id}` | ADMIN | `{displayName?, role?, enabled?}`. Khoá = đăng xuất mọi phiên của user |
| `POST /api/admin/users/{id}/password` | ADMIN | `{newPassword}`: đặt lại mật khẩu, đăng xuất mọi phiên của user |
| `DELETE /api/admin/users/{id}` | ADMIN | Không xoá được chính mình; phiên bị xoá theo |
| `GET /api/admin/users/{id}/sessions` | ADMIN | Các phiên đang hoạt động của một user |
| `DELETE /api/admin/users/{id}/sessions` | ADMIN | Đăng xuất user khỏi mọi thiết bị |
| `GET /api/admin/sessions?page=0&size=50` | ADMIN | Mọi phiên đang hoạt động trên hệ thống (kèm `userId`, `userEmail`), dùng gần nhất trước |
| `DELETE /api/admin/sessions/{id}` | ADMIN | Đóng một phiên bất kỳ |
| `GET /.well-known/jwks.json` | công khai | Khoá công khai để service khác kiểm tra JWT |
| `GET /api/health` | công khai | `{"status":"ok"}` |

Kết quả đăng nhập / làm mới:

```json
{ "accessToken": "eyJ…", "tokenType": "Bearer", "expiresIn": 900, "expiresAt": "…",
  "refreshToken": "01a1b6a2-…-3dda8e824257.Xq3…(43 ký tự)", "refreshExpiresAt": "…",
  "sessionId": "01a1b6a2-…", "user": { "id": "…", "email": "…", "role": "USER", … } }
```

Phiên (`/sessions`): `{id, deviceName, ip, userAgent, createdAt, lastUsedAt, expiresAt, current}` (+ `userId`, `userEmail` ở API ADMIN).

Quy tắc: mật khẩu 8–72 byte; email không trùng (không phân biệt hoa/thường); hệ thống **luôn còn ít nhất một ADMIN đang hoạt động** (không hạ quyền / khoá / xoá được ADMIN cuối cùng); đăng nhập sai 10 lần / 15 phút cho một email (hoặc 50 lần cho một IP) thì bị chặn tạm (429).

Ví dụ:

```bash
curl -s -X POST localhost:8002/api/auth/login -H 'Content-Type: application/json' \
     -d '{"email":"admin@example.com","password":"...","deviceName":"Laptop"}'
curl -s -X POST localhost:8002/api/auth/refresh -H 'Content-Type: application/json' -d '{"refreshToken":"..."}'
curl -s localhost:8002/api/admin/users?role=VERIFIED_USER -H "Authorization: Bearer $TOKEN"
curl -s -X PATCH localhost:8002/api/admin/users/<id> -H "Authorization: Bearer $TOKEN" \
     -H 'Content-Type: application/json' -d '{"role":"VERIFIED_USER"}'
```

## Access token, refresh token và cách các tool khác dùng

**Access token** (JWT ký RS256) sống `JWT_ACCESS_TTL` (mặc định **15 phút**), gửi kèm mọi request:

```json
{ "iss": "user-service", "sub": "<uuid user>", "sid": "<uuid phiên>", "email": "...", "name": "...",
  "role": "VERIFIED_USER", "ver": 3, "iat": ..., "exp": ..., "jti": "..." }
```

**Refresh token** (chuỗi ngẫu nhiên 256 bit, không phải JWT) chỉ gửi tới `/api/auth/refresh` và `/api/auth/logout`. Cách dùng ở client:

1. Đăng nhập → lưu cả hai token.
2. Gọi API bằng access token. Gặp **401** → gọi `/api/auth/refresh` với refresh token → thay **cả hai** token bằng token mới → gọi lại API.
3. `refresh` trả **401** (phiên đã đóng / hết hạn / bị thu hồi) → về màn hình đăng nhập. Trả **409** nghĩa là tab khác vừa làm mới trước: đọc lại token mới nhất rồi thử lại.
4. Đăng xuất → `/api/auth/logout` với refresh token, rồi xoá token ở client.

Các endpoint `/api/auth/*` bỏ qua header `Authorization`, nên client có gắn sẵn access token đã hết hạn cũng vẫn làm mới / đăng xuất được.

**Xoay vòng và phát hiện token bị lộ**: mỗi lần làm mới, refresh token cũ hết dùng. Nếu một refresh token cũ bị dùng lại (vd. kẻ gian lấy được token cũ), service coi như bị lộ và **thu hồi cả phiên**: cả kẻ gian lẫn chủ thật đều phải đăng nhập lại. Ngoại lệ: token vừa bị thay trong vòng 30 giây (2 tab làm mới cùng lúc) chỉ bị trả 409.

**Trong user-service**, mỗi request còn kiểm tra phiên `sid` với DB, nên đăng xuất / thu hồi phiên / khoá user có hiệu lực **ngay**; đổi role thì access token cũ bị từ chối, client làm mới là có role mới.

**Ở service khác**: chỉ cần kiểm tra chữ ký bằng khoá công khai, không gọi lại user-service cho mỗi request. Với Spring Boot, thêm `spring-boot-starter-oauth2-resource-server` rồi:

```yaml
spring:
  security:
    oauth2:
      resourceserver:
        jwt:
          jwk-set-uri: http://127.0.0.1:8002/.well-known/jwks.json   # cùng VPS
```

Role lấy từ claim `role`, user từ `sub`. Phiên bị thu hồi vẫn qua được ở service khác **tối đa 15 phút** (tới khi access token hết hạn và không làm mới được nữa). Cần chặt hơn thì giảm `JWT_ACCESS_TTL`, hoặc cho service đó gọi `GET /api/me` ở các thao tác quan trọng.

**Web (cookie mode)**: giao diện web gửi header `X-Auth-Mode: cookie` tới `/api/auth/login`, `/refresh`, `/logout`.
Khi đó refresh token **không có trong JSON** (`refreshToken: null`) mà nằm trong cookie
`tb_refresh` do server đặt: `HttpOnly; Secure; SameSite=Strict; Path=/user-service/api/auth; Max-Age=<hạn phiên>`.

- Script trên trang không đọc được cookie này (XSS không lấy được refresh token); trình duyệt chỉ gửi nó tới các API đăng nhập.
- `refresh` / `logout` đọc token từ cookie, không cần body. Header `X-Auth-Mode` là lớp chống CSRF: trang khác không gửi
  được header tự đặt mà không qua CORS preflight (bị từ chối), nên chỉ có cookie thì bị trả 401.
- `refresh` trả 401 thì cookie hỏng cũng bị xoá; `logout` luôn xoá cookie.
- Chuyển phiên cũ sang cookie: `refresh` có header + `{refreshToken}` trong body thì vẫn nhận, và đặt cookie.
- Access token (15 phút) web lưu ở `localStorage["tb-auth"]` = `{access, accessExp, user}`, dùng chung mọi tab
  (`hub/frontend/src/shared/auth.js`: chỉ một tab làm mới mỗi lúc, nhờ Web Locks).

Client khác (app di động, script) không gửi header: vẫn nhận refresh token trong JSON như cũ, lưu trong Keychain / Keystore.

**Khoá ký** nằm ở `JWT_KEY_FILE` (Docker: volume `user-service-jwtkeys`, file `/data/jwt-private.pem`), tự tạo lần đầu. Hãy sao lưu file này. Mất file thì service tạo khoá mới và mọi token đã cấp hết hiệu lực (mọi người đăng nhập lại), dữ liệu user không ảnh hưởng.

## Chạy trên máy (dev)

Service luôn dùng PostgreSQL (database + role `users`); chỉ đổi được host / port. Trên máy cần một PostgreSQL có
database `users`, vd. chạy `postgres/` ở máy (xem `postgres/README.md`) hoặc nối tới PostgreSQL trên VPS qua SSH tunnel
(`ssh -N -L 5432:127.0.0.1:5432 ubuntu@<IP-VPS>`).

```powershell
cd D:\Kai\tool\user-service\backend
$env:DB_HOST="localhost"; $env:DB_PASSWORD="<mật khẩu role users>"
$env:ADMIN_EMAIL="..."; $env:ADMIN_PASSWORD="..."
mvn spring-boot:run                              # http://localhost:8002/api/health
```

Test: `mvn test` (chạy cả luồng: ADMIN tạo user → đăng nhập 2 thiết bị → làm mới, phát hiện token cũ bị dùng lại → đăng xuất → đổi role → ADMIN thu hồi phiên → đổi mật khẩu → giới hạn số phiên → khoá / xoá user → chặn dò mật khẩu, trên H2 trong bộ nhớ).

## Deploy lên VPS

### Tự deploy bằng GitHub Actions (khuyên dùng)

Workflow `.github/workflows/user-service.yml` (ở gốc repo `tool`) chạy khi push lên `main` có thay đổi trong `user-service/` (trừ `.md`) hoặc
bấm *Run workflow*: test + build jar trên GitHub → chép lên VPS (`/home/ubuntu/app/user-service`) → chạy
`deploy/docker-compose.vps.yml` (image `eclipse-temurin:21-jre`, không build trên VPS) → kiểm tra `/api/health`; lỗi thì tự
quay về bản trước.

Cần có trước: PostgreSQL chung đang chạy (`postgres/README.md`).

| Loại | Tên | Bắt buộc | Mặc định / ghi chú |
|---|---|---|---|
| Secret | `ORACLE_HOST`, `ORACLE_SSH_KEY` | ✓ | Dùng chung cho cả repo `tool` (`ORACLE_USER`, `ORACLE_PORT` tuỳ chọn) |
| Secret | `USER_SERVICE_DB_PASSWORD` | ✓ | Mật khẩu role `users` trong PostgreSQL chung (trong container vẫn là `DB_PASSWORD`) |
| Secret | `ADMIN_EMAIL`, `ADMIN_PASSWORD` | lần đầu | ADMIN đầu tiên, chỉ dùng khi chưa có ADMIN nào. Đăng nhập được rồi thì xoá `ADMIN_PASSWORD` |
| Variable | `DB_HOST`, `DB_PORT` | | `postgres` (container trên mạng Docker dùng chung), `5432`. Chỉ đổi khi PostgreSQL ở chỗ khác: điền **IP / tên máy**, không điền cả chuỗi JDBC |
| Variable | `ADMIN_NAME`, `CORS_ORIGINS`, `JWT_ISSUER`, `JWT_ACCESS_TTL`, `SESSION_IDLE_TTL`, `SESSION_MAX_AGE`, `MAX_SESSIONS_PER_USER`, `MAX_LOGIN_FAILS`, `LOGIN_FAIL_WINDOW`, `USER_SERVICE_JAVA_OPTS`, `USER_SERVICE_APP_DIR` | | Như bảng cấu hình bên dưới |

Khoá ký JWT nằm ở volume Docker `user-service-jwtkeys`, deploy không bao giờ thay. Lần deploy tự động đầu tiên, nếu VPS đang
chạy bản cài tay (thư mục `backend`, volume `backend_jwtkeys`), script tự chép khoá cũ sang và gỡ container cũ: token đã cấp
vẫn dùng được, không ai bị đăng xuất.

### Cách A — Docker (cài tay)

Database dùng **PostgreSQL chung** (thư mục `postgres`, container `postgres` trên mạng Docker dùng chung, database `users`): cài nó trước (`postgres/README.md`), và `DB_PASSWORD` ở đây là mật khẩu role `users` tạo lúc cài. Xem / sửa dữ liệu bằng DBeaver: `postgres/README.md`.

```bash
# Đưa thư mục này lên VPS, vd. /opt/tool/user-service/backend
cd /opt/tool/user-service/backend
docker network create toolbox               # 1 lần: mạng chung để file-transfer gọi http://user-service:8080
cp .env.example .env && nano .env          # DB_PASSWORD (mật khẩu role users), ADMIN_EMAIL, ADMIN_PASSWORD
docker compose up -d --build
docker compose logs -f user-service        # thấy "Da tao ADMIN dau tien" là xong
curl http://127.0.0.1:8002/api/health
```

Sau khi đăng nhập được, nên xoá `ADMIN_PASSWORD` khỏi `.env` (đã có ADMIN thì biến này bị bỏ qua) và đổi mật khẩu qua `POST /api/me/password`.

Sao lưu: PostgreSQL chung tự sao lưu mỗi ngày (xem `postgres/README.md`).

### Cách B — Không Docker

Làm theo hướng dẫn ở đầu `deploy/user-service.service` (PostgreSQL cài thẳng trên VPS).

### Tên miền + HTTPS

Dùng `deploy/nginx-user-service.conf` (tên miền riêng như `id.ten-mien-cua-ban.vn` hoặc đường dẫn con), rồi `certbot --nginx`. **Bắt buộc HTTPS** vì mật khẩu và token đi qua đây. Nếu trang web của tool khác (khác tên miền) gọi API này từ trình duyệt, đặt `CORS_ORIGINS`.

## Cấu hình (biến môi trường)

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `PORT` | 8002 | |
| `DB_HOST`, `DB_PORT` | postgres, 5432 | PostgreSQL chung; database và user cố định là `users` |
| `DB_PASSWORD` | *(trống)* | Mật khẩu role `users` (bắt buộc) |
| `DDL_AUTO` | update | Hibernate tự tạo bảng / thêm cột, index |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | *(trống)* | Chỉ dùng khi chưa có ADMIN nào. Email đã tồn tại thì được nâng lên ADMIN |
| `JWT_ISSUER` | user-service | |
| `JWT_ACCESS_TTL` | 15m | Thời hạn access token |
| `SESSION_IDLE_TTL` | 30d | Phiên / refresh token hết hạn nếu không dùng trong khoảng này |
| `SESSION_MAX_AGE` | 90d | Phiên sống tối đa kể từ lúc đăng nhập |
| `SESSION_REUSE_GRACE` | 30s | Khoảng an toàn khi 2 tab làm mới cùng lúc |
| `MAX_SESSIONS_PER_USER` | 20 | Số thiết bị đăng nhập tối đa mỗi user |
| `JWT_KEY_FILE` | ./data/jwt-private.pem | Khoá RSA ký token |
| `AUTH_COOKIE_NAME` | tb_refresh | Tên cookie refresh token (web) |
| `AUTH_COOKIE_PATH` | /user-service/api/auth | Đường dẫn **công khai** của `/api/auth` mà trình duyệt thấy (qua gateway). Cookie chỉ được gửi tới đây |
| `AUTH_COOKIE_SECURE` | true | Chỉ gửi qua HTTPS (localhost vẫn chạy được). `false` chỉ khi thử bằng http trên máy khác |
| `CORS_ORIGINS` | *(trống)* | vd. `https://example.com,https://*.example.com` |
| `MAIL_API_KEY` | *(trống)* | Key của user-service trong `MAIL_CLIENTS` của mail-service; trống = không gửi email |
| `MAIL_SERVICE_URL` | `http://mail-service:8080` | Địa chỉ mail-service trong mạng Docker dùng chung |
| `APP_LOGIN_URL` | `https://kaidz.xyz/` | Link đăng nhập trong email chào mừng |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | `toolbox-redis`, `6379`, *(trống)* | Redis dùng chung ([redis/README.md](../../redis/README.md)): giữ mã OTP đổi mật khẩu (bản băm, hạn 5 phút). Cần khi có `MAIL_API_KEY`; Redis không chạy thì đổi mật khẩu trả 503 |
| `MAX_LOGIN_FAILS` / `LOGIN_FAIL_WINDOW` | 10 / 15m | Chống dò mật khẩu (IP được gấp 5 lần) |

## Chưa có (có thể làm tiếp)

- Xác minh email / quên mật khẩu qua email (cần dịch vụ gửi mail). Hiện ADMIN là người chuyển user lên `VERIFIED_USER` và đặt lại mật khẩu.
- Trang quản trị giao diện (hiện thao tác qua API).
