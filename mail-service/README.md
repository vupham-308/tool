# Gửi mail (mail-service)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Service **nội bộ** gửi email qua **Brevo** cho các service khác (user-service, study-quiz, file-transfer…). Không mở ra
Internet: các service gọi nhau trong mạng Docker dùng chung (cùng mạng với PostgreSQL, tên đặt bằng `SHARED_NETWORK`).

| | |
|---|---|
| Địa chỉ cho service khác | `http://mail-service:8080` (mạng Docker dùng chung) |
| Cổng trên VPS | `127.0.0.1:8040` (chỉ để kiểm tra; nginx / gateway **không** chuyển vào đây) |
| Database | Không có (chỉ đếm giới hạn và chống gửi trùng trong bộ nhớ) |
| Cần có trước | Tài khoản Brevo (API key + email gửi đã xác minh) |
| Deploy | GitHub Actions [`.github/workflows/mail-service.yml`](../.github/workflows/mail-service.yml) |

```
mail-service/
├── backend/   Spring Boot 3.5 (Java 21): API, template, gọi Brevo
│   └── src/main/resources/templates/   template dùng chung (_layout.html + từng template)
└── deploy/    chạy trên VPS từ bản build sẵn: docker-compose.vps.yml, deploy-runtime.sh
```

## Cho nhiều service dùng chung

- **Mỗi service một key** (`MAIL_CLIENTS="user-service=KEY1,study-quiz=KEY2"`), gửi trong header `X-Api-Key`. Key cho biết
  service nào gọi: tên service tự thành **tag** trong Brevo (lọc log theo service) và có **giới hạn riêng** mỗi giờ.
- **3 cách soạn nội dung**, mỗi lần gửi chọn đúng một:
  1. `template` — template có sẵn của mail-service, điền bằng `params` (giao diện thống nhất cho cả bộ công cụ);
  2. `brevoTemplateId` — template thiết kế trên Brevo, điền bằng `params` (`{{ params.code }}` trong Brevo);
  3. `subject` + `html` (và/hoặc `text`) — service tự soạn.
- **Người gửi**: mặc định `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME`. Service đổi được `fromName`; `fromEmail` khác chỉ được nếu nằm
  trong `MAIL_ALLOWED_SENDERS` (địa chỉ cụ thể hoặc `@domain`). Có `replyTo`, `cc`, `bcc`, `tags`, `attachments`.
- **An toàn khi thử lại**: gửi kèm `idempotencyKey` (vd. `reset-<userId>-<tokenId>`): gọi lại cùng key trong 24 giờ trả kết
  quả cũ, không gửi lần hai.
- **Dry run**: chưa có `BREVO_API_KEY` (hoặc `MAIL_DRY_RUN=true`) thì chỉ ghi log, không gửi — tiện khi chạy trên máy.

## API

| API | Mô tả |
|---|---|
| `POST /api/mail/send` (header `X-Api-Key`) | Gửi 1 email → `200 {id, status: SENT\|DRY_RUN, messageId, recipients}` |
| `GET /api/mail/templates` (header `X-Api-Key`) | Template có sẵn: `name`, `about`, `subject`, `params`, `required` |
| `GET /api/health` | Công khai: `{status, mode: live\|dry-run}` |

Lỗi luôn là `{"message": "..."}`: 400 dữ liệu sai (thiếu param, email sai, quá giới hạn kích thước…), 401 sai key,
403 `fromEmail` không được phép, 429 vượt số email mỗi giờ của service, 502 Brevo lỗi (đã tự thử lại 3 lần với 429 / 5xx).

**Body của `POST /api/mail/send`:**

```json
{
  "to": [{ "email": "an@example.com", "name": "An" }],
  "cc": [], "bcc": [],
  "template": "password-reset",
  "params": { "name": "An", "newPassword": "Xy7k-2qPa", "loginUrl": "https://kaidz.xyz/" },
  "subject": "(tuỳ chọn: thay tiêu đề của template)",
  "fromName": "Thẻ ôn tập",
  "replyTo": { "email": "support@kaidz.xyz" },
  "tags": ["password-reset"],
  "attachments": [{ "name": "hoa-don.pdf", "content": "<base64>" }],
  "idempotencyKey": "reset-7f3a-1"
}
```

**Template có sẵn** (`GET /api/mail/templates` để xem đủ):

| Template | Params (`*` bắt buộc) | Dùng cho |
|---|---|---|
| `generic` | `title*`, `message*`, `actionUrl`, `actionText` | Thông báo chung, có nút tuỳ chọn |
| `welcome` | `name*`, `email`, `password`, `loginUrl` | Tài khoản mới (user-service gửi khi ADMIN tạo tài khoản, kèm mật khẩu ban đầu dạng chữ) |
| `password-reset` | `newPassword*`, `name`, `email`, `loginUrl` | Gửi **mật khẩu mới dạng chữ** sau khi đặt lại (kèm nhắc đổi mật khẩu sau khi đăng nhập) |
| `verification-code` | `code*`, `expiresMinutes` | Mã xác minh / OTP |
| `share-invite` | `sharedBy*`, `itemName*`, `itemType*`, `openUrl*`, `permission` | Báo được chia sẻ bộ / folder |

Giá trị trong `params` được escape HTML (xuống dòng thành `<br>`); param tên kết thúc bằng `Url` phải là link `http(s)`.
Thêm template: tạo `backend/src/main/resources/templates/<tên>.html` với 2 dòng đầu
`<!-- subject: ... -->`, `<!-- about: ... -->`, dùng `{{param}}` và khối tuỳ chọn `{{#param}}...{{/param}}`; nội dung được
lồng vào `_layout.html` (đầu thư có tên thương hiệu, cuối thư có chú thích).

**Giới hạn** (đổi bằng biến môi trường): tối đa `MAIL_MAX_RECIPIENTS` (50) người nhận mỗi email (to + cc + bcc),
`MAIL_PER_CLIENT_PER_HOUR` (300) email mỗi giờ mỗi service (mỗi người nhận tính 1; gửi lỗi không bị tính), đính kèm tổng
`MAIL_MAX_ATTACHMENT_BYTES` (5 MB), tối đa 10 file, 5 tag.

## Gọi từ service khác

curl (trên VPS, từ một container trong mạng Docker dùng chung):

```bash
curl -s http://mail-service:8080/api/mail/send -H "X-Api-Key: $MAIL_API_KEY" -H 'Content-Type: application/json' \
  -d '{"to":[{"email":"an@example.com"}],"template":"verification-code","params":{"code":"482913","expiresMinutes":10}}'
```

Spring Boot (`RestClient`), ví dụ trong user-service:

```java
// application.properties: app.mail.url=${MAIL_SERVICE_URL:http://mail-service:8080}  app.mail.key=${MAIL_API_KEY:}
RestClient mail = RestClient.builder().baseUrl(mailUrl).defaultHeader("X-Api-Key", mailKey).build();
mail.post().uri("/api/mail/send").contentType(MediaType.APPLICATION_JSON)
    .body(Map.of(
        "to", List.of(Map.of("email", user.getEmail(), "name", user.getDisplayName())),
        "template", "welcome",
        "params", Map.of("name", user.getDisplayName(), "loginUrl", "https://kaidz.xyz/"),
        "idempotencyKey", "welcome-" + user.getId()))
    .retrieve().toBodilessEntity();
```

Service gọi cần: nằm trong mạng Docker dùng chung (như các service hiện có), biến `MAIL_API_KEY` (đúng key của nó trong `MAIL_CLIENTS`).
Nên gửi mail **sau** khi lưu dữ liệu xong, và đừng để lỗi gửi mail làm hỏng thao tác chính (bắt lỗi, ghi log).

## Cài Brevo (làm 1 lần)

1. Tạo tài khoản [brevo.com](https://www.brevo.com) → **Senders, Domains & Dedicated IPs**: thêm và xác minh domain
   `kaidz.xyz` (thêm các bản ghi DNS DKIM / DMARC Brevo đưa) hoặc ít nhất xác minh địa chỉ gửi `no-reply@kaidz.xyz`.
   Chưa xác minh thì Brevo từ chối thư (lỗi 400 "sender not valid").
2. **SMTP & API → API keys** → *Generate a new API key* → đó là `BREVO_API_KEY` (bắt đầu bằng `xkeysib-`).
3. (Tuỳ chọn) Thiết kế template trên Brevo → lấy **ID** để gửi bằng `brevoTemplateId`.

## Biến môi trường

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `BREVO_API_KEY` | trống | Trống = dry run (chỉ ghi log) |
| `MAIL_CLIENTS` | **bắt buộc** | `tên=key,tên=key`; tên: a-z 0-9 -, key ≥ 24 ký tự ngẫu nhiên |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | `no-reply@kaidz.xyz`, Hộp đồ nghề | Người gửi mặc định (đã xác minh trên Brevo) |
| `MAIL_ALLOWED_SENDERS` | trống | `fromEmail` khác được phép: `support@kaidz.xyz,@mail.kaidz.xyz` |
| `MAIL_BRAND_NAME`, `MAIL_BRAND_URL` | Hộp đồ nghề, `https://kaidz.xyz` | Đầu / cuối thư của template có sẵn |
| `MAIL_PER_CLIENT_PER_HOUR` | 300 | Email mỗi giờ mỗi service |
| `MAIL_MAX_RECIPIENTS` | 50 | Người nhận mỗi email |
| `MAIL_MAX_ATTACHMENT_BYTES` | 5242880 | Tổng dung lượng đính kèm |
| `MAIL_DRY_RUN` | `false` | `true` = không gửi dù có key |
| `MAIL_IDEMPOTENCY_TTL` | `24h` | Thời gian nhớ `idempotencyKey` |

Tạo key cho từng service (PowerShell):

```powershell
-join ((1..40) | ForEach-Object { '{0:x}' -f (Get-Random -Max 16) })
```

## Chạy trên máy

```powershell
cd mail-service\backend; $env:MAIL_CLIENTS='dev=dev-key-dev-key-dev-key-dev'; mvn spring-boot:run
```

Không có `BREVO_API_KEY` nên chạy dry run: email hiện trong log. Test: `mvn test` (Brevo được giả lập).

## Deploy

Push thay đổi trong `mail-service/` (hoặc *Run workflow* `mail-service.yml`): test + build trên GitHub → chép lên VPS →
`docker compose` (`deploy/docker-compose.vps.yml`) → kiểm tra `/api/health` → lỗi thì quay về bản trước.
Cần secret `MAIL_CLIENTS` (bắt buộc) và `BREVO_API_KEY`; các biến khác ở bảng trên đặt trong *Variables* nếu muốn đổi.
