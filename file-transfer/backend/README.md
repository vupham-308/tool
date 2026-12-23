# Chuyển File — Spring Boot + React

> Thuộc bộ **Hộp đồ nghề**: [README gốc](../../README.md) · tổng quan file-transfer: [../README.md](../README.md)

Gửi nhiều file một lúc giữa máy tính và điện thoại (tham khảo CopyPaste.me). Máy A bấm **Tạo phiên mới** → hiện QR + link và mã 6 số. Máy B:

- **quét QR / mở link** → kết nối ngay, **không cần xác minh**;
- hoặc **nhập mã 6 số** → thêm bước 2: hai máy so **mã xác minh 4 số**, bấm "Khớp" ở cả hai bên.

Sau đó gửi/nhận file và **text** (ghi chú, link, mã…; mã hoá, đi thẳng khi được, không lưu ở đâu) theo cả hai chiều. Cả hai máy đều thấy **danh sách thiết bị trong phiên**: tên thiết bị, IP, cách vào (tạo phiên / link / mã), tài khoản (nếu đăng nhập), giờ vào, đang nối trực tiếp hay qua máy chủ.

| Ai | Gửi file | Kho lưu trữ R2 |
|---|---|---|
| Khách / `USER` | trực tiếp P2P (mã hoá đầu-cuối), tối đa `MAX_TRANSFER` (100 MB) mỗi lượt. Không nối thẳng được thì đi qua máy chủ (relay), **tối đa `RELAY_QUOTA` (50 MB) mỗi phiên** | — |
| `VERIFIED_USER` / `ADMIN` (đăng nhập bằng [user-service](../../user-service/README.md)) | **mọi file tải lên kho tạm R2 rồi gửi link** qua kênh mã hoá; máy kia tải từ Cloudflare. Tự xoá sau 5 phút nếu không gia hạn | tải lên với thời gian lưu tuỳ chọn (≤ 90 ngày), chia sẻ link, hạn mức tổng `USER_QUOTA` (2 GB; USER thường: `BASIC_QUOTA` 100 MB) |

Text luôn đi qua kênh mã hoá giữa hai máy (P2P khi được, relay khi không), tối đa 20.000 ký tự mỗi lần.
Relay bị giới hạn nhỏ để không dùng hết băng thông VPS: dữ liệu relay chỉ đi qua bộ nhớ, không ghi xuống đĩa.

- **Backend** (thư mục này): Spring Boot 3.5, Java 21, WebSocket, PostgreSQL. Ghép đôi, chuyển tiếp gói tin đã mã hoá, và quản lý file trên R2 (bảng `stored_files`). File gửi trực tiếp **không bao giờ ghi xuống đĩa VPS**; file lên kho đi thẳng từ trình duyệt lên R2, cũng không qua VPS.
- **Giao diện**: React 19 + Vite trong frontend chung của bộ công cụ (`hub/frontend/src/file-transfer/`, trang `/file-transfer/`).
  Mã hoá, chia gói, ghép file, tạo .zip đều chạy trong trình duyệt.
- Thư mục này chỉ là API + WebSocket: file jar `file-transfer.jar`, cổng 8030; gateway chuyển `/file-transfer/api/**` và
  `/file-transfer/ws` vào đây.

## Kiến trúc

```
   Máy A (trình duyệt)                    VPS: Spring Boot                     Máy B (trình duyệt)
 ┌──────────────────────┐              ┌──────────────────────┐              ┌──────────────────────┐
 │ React UI             │   WebSocket  │ /ws  RelayHandler    │   WebSocket  │ React UI             │
 │ Session ─ SecureLink ├─────────────►│  • phòng theo mã 6 số│◄─────────────┤ Session ─ SecureLink │
 │ TransferManager      │  ① ghép đôi  │  • chuyển tiếp signal│  ① ghép đôi  │ TransferManager      │
 │                      │  ② trao khoá │  • relay gói đã mã   │  ② trao khoá │                      │
 │                      │  ④ relay*    │    hoá (dự phòng)    │  ④ relay*    │                      │
 │                      │              │ /api/config          │              │                      │
 └──────────┬───────────┘              └──────────────────────┘              └───────────┬──────────┘
            │                ③ WebRTC DataChannel (P2P, đi thẳng giữa 2 máy)              │
            └────────────────────────────────────────────────────────────────────────────┘
                     * relay chỉ dùng khi P2P không thông (NAT đối xứng, 4G, mạng công ty)
```

1. **Ghép đôi**: `create` → máy chủ cấp **mã 6 số** và **token** 128-bit (cả hai từ SecureRandom). Máy tạo phiên tự sinh thêm **khoá bí mật** 128-bit và ghép thành link `https://…/#t=<token>.<khoá>` (cũng là nội dung QR). Phần sau dấu `#` không bao giờ được trình duyệt gửi lên máy chủ, nên máy chủ chỉ biết token, không biết khoá. `join` bằng mã hoặc token → phòng đủ 2 máy. Phòng chờ quá 10 phút tự huỷ; mỗi IP nhập sai mã/token 10 lần / 10 phút thì bị chặn tạm.
2. **Trao đổi khoá + xác thực**: ECDH P-256 có *cam kết trước* (khách gửi hash khoá → chủ gửi khoá → khách mở khoá), hai bên suy ra khoá AES-GCM 256. Bước xác thực tuỳ cách vào:
   - **Link / QR**: mỗi máy gửi HMAC-SHA256(khoá bí mật, vai trò ‖ 2 khoá công khai). Chỉ máy có link thật mới ký đúng, kẻ đứng giữa (kể cả máy chủ) không có khoá nên không giả được → **kết nối ngay, không cần mã 4 số**. Link bị sửa hoặc sai → máy vào bị báo "Link không hợp lệ", máy tạo phiên chỉ từ chối thiết bị đó và vẫn giữ phiên.
   - **Mã 6 số**: mã ngắn, ai cũng có thể nhìn thấy, nên hai máy hiện **mã xác minh 4 số** suy ra từ khoá chung. Vì khoá đã "chốt" trước, kẻ đứng giữa không dò được cặp khoá cho ra cùng mã; người dùng so 4 số rồi bấm "Khớp" ở cả hai máy.
3. **P2P**: chủ phòng mở WebRTC DataChannel, SDP/ICE đi qua máy chủ. Thông thì file đi thẳng, không tốn băng thông VPS.
4. **Relay dự phòng**: trong lúc chờ P2P (tối đa ~12 giây) hoặc khi P2P thất bại, gói tin đi qua WebSocket; máy chủ chỉ chép từng gói sang máy kia.

Mọi gói (P2P lẫn relay) đều mã hoá AES-GCM ở tầng ứng dụng, có số thứ tự chống phát lại và gắn với kênh + chiều gửi. Giao thức file: `offer` → `accept/reject` → các gói 64 KB → `file-end` → `ack` (cửa sổ 4 MB chưa xác nhận để không làm tràn bộ đệm máy chủ) → `done`. Máy nhận kiểm tra giới hạn, vị trí từng gói, kích thước từng file, tính CRC32 để tạo .zip ngay.

```
D:\Kai\tool\file-transfer\
├── backend\                             ← thư mục này (BE)
│   ├── pom.xml                          # chỉ backend
│   ├── src/main/java/com/kai/filetransfer/
│   │   ├── controller/                  # FileController (/api/files), SharedFileController (link tải), ConfigController,
│   │   │                                #   RelayHandler (WebSocket /ws: create, join, peers, signal, relay nhị phân)
│   │   ├── service/FileService.java     # tải lên, hạn mức, gia hạn, link chia sẻ, job xoá file hết hạn mỗi phút
│   │   ├── service/RoomRegistry.java    # phòng, mã 6 số + token, thiết bị, giới hạn IP, hạn mức relay (không phụ thuộc Spring)
│   │   ├── client/R2Client.java         # gọi Cloudflare R2: multipart, URL ký sẵn, HEAD, DELETE
│   │   ├── client/SigV4.java            # ký request kiểu AWS SigV4 (không cần AWS SDK)
│   │   ├── repository/                  # StoredFileRepository (Spring Data JPA)
│   │   ├── model/StoredFile.java        # entity bảng stored_files
│   │   ├── dto/request, dto/response/   # JSON vào / ra (StartUploadRequest, FileResponse, ...)
│   │   ├── exception/                   # ApiException + ApiExceptionHandler
│   │   ├── config/                      # SecurityConfig (/api/files/** chỉ VERIFIED_USER/ADMIN, JWKS user-service),
│   │   │                                #   WebSocketConfig (/ws, lấy IP thật sau nginx), AppProperties
│   │   └── util/UuidV8.java             # sinh id UUIDv8 theo thời gian
│   ├── src/test/...                     # RoomRegistry, SigV4 (ví dụ chuẩn AWS), FileService
│   ├── Dockerfile, docker-compose.yml   # build context = thư mục này
│   └── deploy/                          # systemd

Giao diện (hub/frontend/src/file-transfer/):
    ├── transfer/                        # crypto, link (kênh mã hoá), transfers (giao thức), peer (WebRTC), session, zip
    ├── auth.js, cloud.js                # đăng nhập user-service; tải lên R2 chia phần, thử lại khi mất mạng
    └── components/                      # PairView, DeviceList, SendPanel, TransferList, QrCode, AccountBar, StoragePanel, DownloadView
    (test giao thức: hub/frontend/test/file-transfer.test.js, chạy npm test trong hub/frontend)
```

## Giao thức WebSocket `/ws`

| Gửi lên (JSON) | Trả về |
|---|---|
| `{"t":"create","name":"Windows · Chrome","auth":"<access token, tuỳ chọn>"}` | `{"t":"created","code":"123456","token":"…22 ký tự…"}` |
| `{"t":"join","code":"123456","name":…}` hoặc `{"t":"join","token":"…","name":…}` | máy vào: `{"t":"joined","via":"code"\|"token"}` · chủ phòng: `{"t":"peer-joined","via":…}` |
| `{"t":"auth","auth":"<access token \| null>"}` | đăng nhập / đăng xuất giữa phiên: máy chủ cập nhật danh sách thiết bị cho cả hai máy |
| *(máy chủ tự gửi khi có thay đổi)* | `{"t":"peers","list":[{"role":"host"\|"guest","via":null\|"code"\|"token","name","ip","since":epochMs,"account","verified","self"}]}` |
| `{"t":"signal","data":{…}}` | chuyển nguyên văn sang máy kia |
| `{"t":"ping"}` | `{"t":"pong"}` (client gửi mỗi 25 giây) |
| `{"t":"leave"}` | máy kia nhận `{"t":"peer-left","closed":true/false}` |
| *khung nhị phân* | chuyển nguyên văn sang máy kia (đã mã hoá, ≤ 256 KB/khung) |

Lỗi: `{"t":"error","code":"not_found|full|own_room|bad_code|rate_limited|too_many_rooms|ip_limit|relay_quota|bad_request"}`. Phòng chờ hết hạn: `{"t":"expired"}`.

`GET /api/config` → `{"maxTransfer","maxFiles","roomTtlSeconds","iceServers":[…],"authUrl":"/user-service","storage":{"enabled","verifiedDirectMax","tempTtlSeconds","maxRetentionMinutes","quotaBytes"}}`.

Máy chủ kiểm tra `auth` bằng khoá công khai của user-service; token hợp lệ với role `VERIFIED_USER`/`ADMIN` thì thiết bị được đánh dấu `verified`. Máy nhận dựa vào đó để chấp nhận lượt gửi tới 500 MB (máy chủ là bên xác nhận, máy gửi không tự khai được).

## Kho lưu trữ R2

**Luồng tải lên** (trình duyệt → R2 trực tiếp, không qua VPS):

1. `POST /api/files {name,size,type,kind:"TEMP"|"KEEP",retentionMinutes}` → máy chủ kiểm tra hạn mức, tạo multipart upload trên R2, trả kích thước mỗi phần + URL ký sẵn cho 10 phần đầu.
2. Trình duyệt `PUT` từng phần (16 MB, 4 phần song song, mỗi phần thử lại tới 5 lần) thẳng lên R2; xin thêm URL bằng `POST /api/files/{id}/parts`.
3. `POST /api/files/{id}/complete {parts:[{partNumber,etag}]}` → máy chủ ghép phần, **kiểm tra kích thước thật trên R2** (khai thiếu để lách hạn mức thì bị xoá), đặt hạn: `TEMP` = 5 phút, `KEEP` = thời gian đã chọn.

**Tải về**: link `https://…/#f=<token>` mở trang tải (không cần đăng nhập) → `GET /api/files/s/{token}/download` chuyển hướng tới URL R2 ký sẵn 10 phút với tên file gốc → trình duyệt ghi thẳng xuống đĩa, file lớn bao nhiêu cũng không tốn RAM. File tạm có người đang tải thì tự kéo dài hạn đủ để tải xong (5 phút + kích thước ÷ 2 MB/s).

**Tự xoá — 4 lớp:**

1. **Chặn ngay**: link kiểm tra `expires_at` mỗi lần mở; quá hạn là 404 dù file chưa kịp xoá.
2. **Redis — xoá đúng lúc hết hạn** (`EXPIRY_VIA_REDIS=true`, mặc định khi deploy bằng workflow): mỗi file / text có khoá
   `ft:exp:file:{id}` / `ft:exp:note:{id}` trong Redis dùng chung, hết hạn đúng `expires_at` (gia hạn = đặt lại hạn khoá,
   xoá tay = gỡ khoá). Khoá hết hạn → Redis phát sự kiện `expired` → file-transfer đối chiếu database rồi xoá file trên R2 /
   xoá text ngay. Khởi động lại thì đặt lại khoá cho mọi mục còn hạn (Redis không lưu xuống đĩa). Redis chưa chạy thì
   service vẫn chạy và thử kết nối lại mỗi 30 giây.
3. **Job quét database** (`FileService.sweep`, `NoteService.sweep`, mỗi `EXPIRY_SWEEP_INTERVAL`: 10 phút khi có Redis,
   1 phút khi không): dọn những gì sự kiện Redis bỏ lỡ (service đang tắt / deploy, Redis khởi động lại), huỷ upload bỏ dở.
   R2 lỗi thì lần sau thử lại.

4. **Lifecycle của bucket** (lưới an toàn): xoá object dưới `files/` sau 91 ngày (xem phần cài đặt R2).

### Phân loại file theo tính năng

`stored_files.source_feature` xác định danh sách đích: `MY_FILE`, `MY_CONSOLE` hoặc `DEVICE_TRANSFER`.
Một file chuyển tạm được lưu lại sẽ sang `MY_FILE`; kết quả PDF cũng vào `MY_FILE`.
My Note dùng bảng `personal_notes`. Hạn mức file vẫn tính theo tài khoản.

Khi nâng cấp database đã có dữ liệu, dừng backend cũ để tránh phát sinh dòng chưa có nguồn, sau đó
chạy `psql -v ON_ERROR_STOP=1 -d filetransfer -f deploy/backfill-stored-file-sources.sql` bằng tài khoản có
quyền sửa schema, rồi triển khai backend và frontend mới. Script báo số lượng theo nguồn và rollback
nếu có dòng chưa xác định được. Script in ID để kiểm tra các file có thời hạn 0 nhưng thiếu dấu hiệu
Console hoặc file `KEEP` có tên kiểu Console nhưng thiếu bằng chứng về nguồn. Có thể chạy lại sau khi
gán nguồn cho những ID đã xác minh. Cài đặt mới với
`DDL_AUTO=update` được Hibernate tạo cột lúc khởi động.

My Console: file `hdn-console__(code|poll)__*.txt` chỉ VERIFIED_USER / ADMIN được tải lên, lưu không thời hạn
và vẫn tính vào hạn mức tài khoản. Backend đặt `retentionMinutes=0` (giá trị nội bộ), trả `expiresAt=null` sau khi
hoàn tất. Khi còn UPLOADING vẫn áp deadline 1 giờ. File mới nằm ở `console/`, ngoài quy tắc lifecycle `files/`.
Mở My Console sẽ chuyển các lệnh cũ còn đọc được sang kho vĩnh viễn; giữ nguyên nội dung, chỉ xoá bản cũ sau khi
bản mới lưu thành công. Link chia sẻ đổi khi chuyển. File đã hết hạn/đã bị xoá không thể tự khôi phục.
Triển khai backend và frontend cùng nhau; bảo đảm bucket không có lifecycle xoá toàn bucket hoặc tiền tố `console/`.


| API (cần access token VERIFIED_USER/ADMIN) | Mô tả |
|---|---|
| `GET /api/files` | File của mình + `usedBytes`, `quotaBytes` |
| `POST /api/files`, `POST /api/files/{id}/parts`, `POST /api/files/{id}/complete` | Tải lên (trên) |
| `PATCH /api/files/{id} {retentionMinutes}` | Gia hạn kể từ bây giờ; file tạm thành file lưu |
| `DELETE /api/files/{id}` | Xoá ngay (chỉ file của mình, kể cả ADMIN) |
| `GET /api/files/s/{token}`, `GET /api/files/s/{token}/download` | Công khai: thông tin + tải về |

**My file** (tab trong giao diện): text và file lưu lên **tài khoản** trong thời gian chọn; mọi máy đăng nhập cùng tài
khoản mở trang là thấy (gọi API bình thường, không cần tạo phiên, mã hay WebSocket). File dùng kho R2 ở trên (tài khoản đã
xác minh); text lưu trong bảng `notes` của PostgreSQL. **Chỉ tài khoản đã xác minh** (VERIFIED_USER / ADMIN) dùng được My
file: tối đa 20.000 ký tự mỗi text, 200 text còn hạn mỗi tài khoản, thời gian lưu ≤ `MAX_RETENTION` (mặc định chọn 5 phút). Text hết hạn bị xoá mỗi phút (`NoteService.sweep`).

| API text (cần access token VERIFIED_USER/ADMIN) | Mô tả |
|---|---|
| `GET /api/notes` | Text còn hạn của mình, mới nhất trước |
| `POST /api/notes {text, retentionMinutes}` | Lưu text |
| `PATCH /api/notes/{id} {retentionMinutes}` | Gia hạn kể từ bây giờ |
| `DELETE /api/notes/{id}` | Xoá (chỉ text của mình) |

**My Note** là tab sổ ghi chú riêng cho **VERIFIED_USER / ADMIN**. Lưu tên và nội dung trong bảng PostgreSQL
`personal_notes`, **không thời hạn**, không cần bật R2. Hibernate tạo bảng mới khi chạy với `ddl-auto=update`.
Mỗi tài khoản tối đa 200 ghi chú, tên tối đa 200 ký tự và nội dung tối đa 100.000 ký tự mỗi ghi chú.
Giao diện tự lưu sau 5 giây ngừng gõ ở tên/nội dung; Ctrl+S (hoặc ⌘S) và nút Save lưu ngay. Chuyển sang tab
My file/Gửi giữa hai máy vẫn tiếp tục autosave. Bản nháp chưa lưu được giữ trong sessionStorage theo tài khoản
để phục hồi khi tải lại tab; lỗi lưu có nút thử lại. Danh sách hỗ trợ tìm theo tên và phần đầu nội dung.

| API My Note (access token VERIFIED_USER/ADMIN, chỉ ghi chú của mình) | Mô tả |
|---|---|
| `GET /api/my-notes` | Danh sách tên, preview, version, updatedAt, mới cập nhật trước |
| `GET /api/my-notes/{id}` | Toàn bộ tên và nội dung ghi chú |
| `PUT /api/my-notes/{id} {title, content, version}` | Tạo với UUID do client cấp và `version: null`; sửa với version đã đọc |
| `DELETE /api/my-notes/{id}?version=...` | Xoá đúng version đã đọc |

`@Version` ngăn hai tab/máy ghi đè bản mới của nhau: API trả 409 khi version cũ, giao diện giữ bản đang soạn và
cho chọn tải bản trên tài khoản hoặc lưu thành bản mới. Retry cùng UUID và cùng nội dung không tạo ghi chú trùng.
Update một ghi chú đã bị xoá trả 404. Triển khai backend file-transfer cùng frontend để bật tab này.

| API quản trị (chỉ ADMIN, chặn ở service và ở gateway) | Mô tả |
|---|---|
| `GET /api/admin/files?page=0&size=50` | Mọi file còn hiệu lực (`size` ≤ 100): `{items, total, page, size}`, mỗi file có `ownerId`, `ownerEmail`, tên, kích thước, hạn; **không** trả link chia sẻ |
| `DELETE /api/admin/files/{id}` | Xoá file của bất kỳ ai (vd. file vi phạm) |
| `GET /api/admin/storage[?refresh=true]` | Dung lượng thật trong bucket R2 (liệt kê bucket, lưu tạm 10 phút vì mỗi lần liệt kê tính phí; `refresh` cách nhau ít nhất 30 giây), số app ghi nhận theo trạng thái, 10 người dùng nhiều dung lượng nhất, trạng thái Redis |

**Lưu ý bảo mật**: file trên kho được mã hoá khi truyền (HTTPS) và khi lưu trên R2 (Cloudflare tự mã hoá), nhưng **không mã hoá đầu-cuối** như khi gửi trực tiếp: ai có link (hoặc có quyền vào bucket) đều đọc được. Giao diện có ghi chú điều này.

### Chạy nền cho Edit file (`/api/jobs`)

Tài khoản đã xác minh bật **Chạy nền, lưu vào File của tôi** ở các công cụ chạy trên máy chủ của Edit file (`/pdf-tools/`):
trang gửi đúng form multipart nó vẫn gửi cho Stirling, service giữ trong file tạm, một worker gửi sang
`http://stirling-pdf:8080/api/v1/<công cụ>` (mạng Docker dùng chung, không bị giới hạn thời gian của trình duyệt / nginx),
rồi tải kết quả thẳng từ VPS lên R2 thành một file **KEEP** của người đó với thời gian lưu họ chọn. Đóng tab vẫn chạy tiếp.
File gửi lên và kết quả tạm bị xoá ngay khi việc kết thúc.

- Ít worker (`JOB_WORKERS`, mặc định 1: Stirling tốn RAM), còn lại xếp hàng; tối đa `JOB_PER_USER` (3) việc đang chờ / chạy
  mỗi người, `JOB_MAX_QUEUE` (20) cả máy chủ; mỗi lần gửi ≤ `JOB_MAX_INPUT` (100MB); chạy lâu quá `JOB_TIMEOUT` (30m) thì lỗi.
- Chỉ các công cụ trong danh sách `JobService.TOOLS` (trùng `PDF_TOOLS` của gateway). Kết quả tính vào `USER_QUOTA`.
- **Lỗi thì gửi email** cho chủ việc qua [mail-service](../../mail-service/README.md) (template `generic`), xong thì không
  gửi gì (file tự hiện trong My file). Cần key của file-transfer trong `MAIL_CLIENTS` và secret `FILE_TRANSFER_MAIL_API_KEY`.
- Service khởi động lại giữa chừng: việc dở dang bị đánh dấu lỗi (có email), file tạm bị xoá. Việc đã xong / lỗi được giữ
  trong danh sách 7 ngày.
- Bên trang Edit file, kết quả làm ngay trên trình duyệt (hoặc chạy không nền) có nút **Lưu vào File của tôi**: tải lên R2
  bằng đúng luồng `POST /api/files` → các phần → `complete` như My file.

| API (VERIFIED_USER / ADMIN) | Mô tả |
|---|---|
| `POST /api/jobs?path=&tool=&name=&retentionMinutes=` | Thân = form multipart cho Stirling (`Content-Type: multipart/form-data; boundary=…`). `path`: công cụ (vd. `misc/compress-pdf`), `tool`: tên hiển thị, `name`: tên file kết quả không đuôi (đuôi theo loại file Stirling trả). 202 + việc |
| `GET /api/jobs` | Việc của mình trong 7 ngày (chưa bị bỏ), mới nhất trước: `status` QUEUED / RUNNING / DONE / FAILED, `error`, `resultFileId`, `waiting` (số việc chờ phía trước) |
| `GET /api/jobs/{id}` | Một việc (trang Edit file hỏi mỗi 4 giây) |
| `DELETE /api/jobs/{id}` | Bỏ khỏi danh sách; việc đang chờ bị huỷ, việc đang chạy thì kết quả bị bỏ đi |

### Cài đặt Cloudflare R2 (làm 1 lần)

1. Dashboard → **R2** → tạo bucket (vd. `toolbox-files`). Không bật public access.
2. **Manage R2 API Tokens** → tạo token quyền *Object Read & Write* cho bucket đó → điền `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` vào `.env`.
3. Bucket → **Settings → CORS policy** (bắt buộc, vì trình duyệt tải thẳng lên R2 và cần đọc header `ETag`):

```json
[
  {
    "AllowedOrigins": ["https://ten-mien-cua-ban.vn"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["*"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3600
  }
]
```

4. Bucket → **Settings → Object lifecycle rules** → thêm rule xoá object sau **91 ngày**, **chỉ áp cho tiền tố `files/`** (hoặc `npx wrangler r2 bucket lifecycle add <bucket> files-91d files/ --expire-days 91`). Đừng để rule áp cho cả bucket: thư mục `library/` (mục dưới, bài học Tiếng Nhật) sẽ bị xoá. Upload dở dang R2 mặc định tự huỷ sau 7 ngày; app tự huỷ sau ~1 giờ.

**Thư mục `library/` (dùng chung bucket)**: file bài học Tiếng Nhật (`library/japanese/`), do service `japanese` ký link
(xem [japanese/README.md](../../japanese/README.md)); file-transfer không đọc thư mục này.

Thiếu bước 3 thì tải lên báo lỗi "R2 không trả ETag" hoặc lỗi CORS trong console.

## Chạy trên máy (dev)

```bash
cd D:\Kai\tool\file-transfer\backend
mvn spring-boot:run                       # API + WebSocket :8030
# giao diện: trong hub/frontend chạy npm run dev (proxy /file-transfer/api, /file-transfer/ws sang :8030)
```

Thử nhanh trên một máy: mở 2 tab `http://localhost:5170/file-transfer/`, tab 1 tạo mã, tab 2 nhập mã.

**Lưu ý khi thử bằng điện thoại**: trình duyệt chỉ cho dùng mã hoá (WebCrypto) trên **HTTPS** hoặc `localhost`. Mở `http://192.168.x.x:5170/file-transfer/` từ điện thoại sẽ báo lỗi. Hãy thử sau khi deploy có HTTPS, hoặc dùng đường hầm HTTPS tạm (vd. `cloudflared tunnel --url http://localhost:5170`).

Build jar: `mvn clean package` → `target/file-transfer.jar`. Test backend: `mvn test`. Test giao thức (giao diện): `npm test` trong `hub/frontend`.

## Deploy lên VPS

Đưa thư mục `file-transfer` lên VPS, ví dụ ở `/opt/tool/file-transfer`.

### Cách A — Docker (khuyên dùng)

```bash
docker network create toolbox                 # 1 lần: mạng chung với user-service
cd /opt/tool/user-service/backend && docker compose up -d --build     # nếu chưa chạy
cd /opt/tool/file-transfer/backend
cp .env.example .env && nano .env            # DB_PASSWORD, R2_*
docker compose up -d --build
docker compose logs -f file-transfer
curl http://127.0.0.1:8030/api/config        # "storage":{"enabled":true,...} là R2 đã cấu hình đúng
```

App nghe ở `127.0.0.1:8030`, chỉ gateway gọi vào (study-quiz 8010, user-service 8002, gateway 8000). Database dùng **PostgreSQL chung** (thư mục `postgres`, container `postgres` trên mạng Docker dùng chung, database `filetransfer`): cài nó trước (`postgres/README.md`), và `DB_PASSWORD` ở đây là mật khẩu role `filetransfer` tạo lúc cài. Xem / sửa dữ liệu bằng DBeaver: `postgres/README.md`. RAM ~400 MB là đủ: máy chủ không giữ file.

### Cách B — Không Docker (jar + systemd)

```bash
mvn clean package                         # trên máy Windows
scp target/file-transfer.jar user@IP_VPS:/tmp/
```

Trên VPS làm theo hướng dẫn ở đầu file `deploy/file-transfer.service`.

### Tên miền + HTTPS (nginx) — bắt buộc HTTPS

nginx trên VPS phục vụ giao diện (file tĩnh của `hub/frontend`) và chuyển `/file-transfer/api/`, `/file-transfer/ws`
(WebSocket, có `Upgrade/Connection`) qua gateway: `gateway/deploy/nginx-host.conf`. Nếu WebSocket bị lỗi
403, đặt `ALLOWED_ORIGINS=https://ten-mien-cua-ban.vn`.

## Cấu hình (biến môi trường)

| Biến | Mặc định | Ghi chú |
|---|---|---|
| `PORT` | 8030 | Cổng HTTP (trong Docker là 8080, map ra 8030) |
| `MAX_TRANSFER` | 100MB | Tổng dung lượng tối đa mỗi lượt gửi |
| `MAX_FILES` | 200 | Số file tối đa mỗi lượt |
| `ROOM_TTL` | 10m | Phòng chờ không ai vào thì tự huỷ |
| `ROOM_MAX_AGE` | 12h | Phòng sống tối đa |
| `MAX_ROOMS` / `MAX_ROOMS_PER_IP` | 1000 / 10 | Giới hạn số phòng |
| `MAX_JOIN_FAILS` / `JOIN_FAIL_WINDOW` | 10 / 10m | Chống dò mã |
| `EXPIRY_VIA_REDIS` | `false` (`true` trong workflow) | Xoá file / text đúng lúc hết hạn nhờ sự kiện hết hạn khoá của Redis dùng chung |
| `EXPIRY_SWEEP_INTERVAL` | `PT1M` (`PT10M` trong workflow) | Chu kỳ job quét database (lưới an toàn) |
| `REDIS_HOST`, `REDIS_PORT`, `REDIS_PASSWORD` | `toolbox-redis`, `6379`, trống | Redis dùng chung ([redis/README.md](../../redis/README.md)) |
| `RELAY_QUOTA` | 50MB | Mỗi phòng được chuyển tối đa bao nhiêu qua máy chủ (relay, khi không nối P2P được). Giao diện chặn file vượt mức này khi đang đi qua máy chủ |
| `ALLOWED_ORIGINS` | *(trống = cùng tên miền)* | Danh sách origin được mở WebSocket |
| `STUN_URLS` | STUN công khai của Google | Cho WebRTC tìm đường P2P |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | *(trống)* | Tuỳ chọn, xem dưới |
| `DB_HOST`, `DB_PORT` | postgres, 5432 | PostgreSQL chung; database và user cố định là `filetransfer`. Chỉ điền IP / tên máy |
| `DB_PASSWORD` | *(trống)* | Mật khẩu role `filetransfer` (bắt buộc) |
| `DDL_AUTO` | update | Hibernate tự tạo bảng `stored_files` / thêm cột, index từ entity `StoredFile` |
| `AUTH_JWKS_URL` | `http://localhost:8002/.well-known/jwks.json` | Máy chủ lấy khoá kiểm tra token của user-service |
| `AUTH_ISSUER` | `user-service` | Phải trùng `JWT_ISSUER` của user-service |
| `AUTH_PUBLIC_URL` | `/user-service` | Trình duyệt gọi để đăng nhập; để trống = ẩn nút đăng nhập |
| `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | *(trống = tắt kho)* | `R2_ENDPOINT` để dùng S3/MinIO khác |
| `R2_BUCKET_LIMIT` | 10GB | Mốc để vẽ thanh dung lượng ở trang quản trị (gói miễn phí của R2 là 10 GB); không chặn tải lên |
| `VERIFIED_DIRECT_MAX` | 500MB | Mức nhận trực tiếp tối đa từ tài khoản đã xác minh (bản cũ của giao diện). Giao diện hiện tại gửi mọi file của tài khoản đã xác minh qua kho R2 |
| `TEMP_TTL` | 5m | File tạm tự xoá sau khoảng này nếu không gia hạn |
| `MAX_RETENTION` | 90d | Thời gian lưu tối đa người dùng chọn được |
| `USER_QUOTA` | 2GB | Tổng dung lượng mỗi tài khoản đã xác minh đang lưu (ADMIN không giới hạn) |
| `BASIC_QUOTA` | 100MB | Tổng dung lượng mỗi USER thường đang lưu (My file) |
| `PART_SIZE` | 16MB | Kích thước mỗi phần khi tải lên (≥ 5MB) |
| `STIRLING_URL` | `http://stirling-pdf:8080` | Stirling-PDF cho việc chạy nền của Edit file (Stirling phải vào mạng Docker dùng chung); trống = tắt chạy nền |
| `JOB_WORKERS`, `JOB_PER_USER`, `JOB_MAX_QUEUE` | 1, 3, 20 | Việc gửi sang Stirling cùng lúc / tối đa việc chờ + chạy mỗi người / cả máy chủ |
| `JOB_MAX_INPUT`, `JOB_TIMEOUT` | 100MB, 30m | File gửi lên lớn nhất mỗi việc / thời gian chạy tối đa |
| `MAIL_API_KEY`, `MAIL_SERVICE_URL`, `APP_URL` | trống, `http://mail-service:8080`, `https://kaidz.xyz` | Email khi việc chạy nền bị lỗi (key của file-transfer trong `MAIL_CLIENTS`; trống = không gửi) / địa chỉ nút trong email |

**Giới hạn gửi trực tiếp được kiểm ở đâu?** Máy gửi chặn ngay khi chọn file; máy nhận kiểm tra lại và từ chối lượt vượt giới hạn (kể cả khi máy gửi bị sửa code). Mức 500 MB chỉ áp dụng khi **máy chủ** xác nhận máy gửi là tài khoản đã xác minh. Máy chủ không đọc được nội dung đã mã hoá nên chỉ giới hạn tổng lưu lượng relay mỗi phòng (`RELAY_QUOTA`) để không bị lạm dụng làm kênh truyền miễn phí.

**TURN (tuỳ chọn).** Không có TURN thì khi P2P thất bại app tự dùng relay WebSocket, nên vẫn luôn chuyển được. Chỉ cần TURN nếu muốn giảm tải relay cho VPS khi có nhiều người dùng sau NAT khó, vd. cài `coturn` trên chính VPS rồi đặt `TURN_URL=turn:ten-mien-cua-ban.vn:3478`.

## Danh sách thiết bị và IP

IP là địa chỉ **máy chủ nhìn thấy** (IP công khai của mạng người dùng; sau nginx thì lấy từ `X-Forwarded-For`, nên nginx phải gửi header này như file mẫu). Hai máy cùng một mạng Wi-Fi thường hiện cùng IP. Tên thiết bị do trình duyệt tự đoán từ User-Agent (vd. "iPhone · Safari"), chỉ để dễ nhận ra, không dùng để xác thực.

## Giới hạn đã biết

- Ai có link/QR đều vào được mà không cần xác minh (đó là mục đích của link). Chỉ gửi link cho thiết bị của mình hoặc người tin cậy; mỗi phiên chỉ nhận 1 thiết bị và máy tạo phiên luôn thấy thiết bị đó trong danh sách.

- File gửi trực tiếp được giữ trong RAM của trình duyệt bên nhận đến khi bấm "Lưu" (tối đa 100 MB, hoặc 500 MB với tài khoản đã xác minh; 500 MB trên điện thoại cũ có thể chậm). File lớn hơn đi qua kho R2 và tải về bằng trình duyệt nên không giới hạn bởi RAM. Tải lại trang là mất các file trực tiếp chưa lưu.
- Gửi qua kho cần **cả hai máy còn mở trang** tới khi máy nhận bấm "Tải về" (hoặc người gửi bấm "Giữ lâu hơn" rồi chia sẻ link).
- Phải giữ trang mở trên cả hai máy; điện thoại khoá màn hình thường làm rớt kết nối (app xin giữ màn hình sáng khi đang kết nối, nếu trình duyệt hỗ trợ). Máy vào có nút **Kết nối lại**; tải lại trang cũng tự nối lại vì link/mã vẫn nằm trên thanh địa chỉ.
- Chưa gửi được cả thư mục: hãy nén thành .zip trước.
