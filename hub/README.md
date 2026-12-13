# Hộp đồ nghề — giao diện (web)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Toàn bộ giao diện của bộ công cụ nằm ở đây: **một** dự án Vite, **một** lần build, **một** workflow deploy.
Các service chỉ còn là API; trình duyệt gọi API qua gateway trên cùng tên miền.

| Trang | Thư mục | Gọi API |
|---|---|---|
| `/` trang chủ | `index.html`, `src/home/` | — |
| `/admin/` quản trị (chỉ ADMIN) | `admin/`, `src/admin/` | `/*/api/admin/**` của mọi service |
| `/account/` tài khoản của tôi (đã đăng nhập) | `account/`, `src/account/` | `/user-service/api/me/**` (tên, mật khẩu, thiết bị) |
| `/study-quiz/` Thẻ ôn tập | `study-quiz/`, `src/study-quiz/` | `/study-quiz/api/**` |
| `/file-transfer/` Chuyển file | `file-transfer/`, `src/file-transfer/` | `/file-transfer/api/**`, WebSocket `/file-transfer/ws` |
| `/pdf-tools/` Edit file (đã đăng nhập) | `pdf-tools/`, `src/pdf-tools/` | `/pdf-tools/api/v1/**` (Stirling-PDF qua gateway) |
| `/qr/` Tạo QR (mã tĩnh: link, VietQR, Wi-Fi, vCard…) | `qr/`, `src/qr/` | — (chạy hết trên trình duyệt) |
| `/dev-tools/` Dev tool (JSON, JWT, sinh khoá, HTML Render, chữ hoa / thường, gọi API lặp, My console) | `dev-tools/`, `src/dev-tools/` | My console: `/file-transfer/api/files` (mỗi lệnh một file `.txt` trong File của tôi, chỉ tài khoản đã xác minh); các tab khác chạy hết trên trình duyệt |
| `/japanese/` Tiếng Nhật (Nghe hiểu Choukai Tasuku: audio + script chạy theo câu + bài tập) | `japanese/`, `src/japanese/` | `/japanese/api/**` ([japanese](../japanese/README.md): tiến độ, link bài học trên R2) |
| (mọi trang) đăng nhập | `src/shared/` | `/user-service/**` |

Mỗi trang là một trang HTML riêng (multi-page), có React riêng (trang chủ và quản trị không dùng React). Code chung:
`src/shared/toolbox.css` (màu, chữ, thanh trên; hai giao diện tối / sáng theo `html[data-theme]`: lựa chọn lưu ở `localStorage["tb-theme"]`, chưa chọn thì theo hệ điều hành, đổi bằng nút mặt trời / mặt trăng trên thanh trên; mỗi trang HTML có đoạn script nhỏ trong `<head>` đặt giao diện trước khi vẽ để không bị nháy), `src/shared/toolbox.js` (`<tb-topbar>`, `<tb-art>`),
`src/shared/auth.js` (đăng nhập: refresh token trong cookie HttpOnly do user-service đặt, access token trong
`localStorage["tb-auth"]`, dùng chung mọi tab; mở tab mới hay tắt trình duyệt vẫn giữ đăng nhập tới khi phiên hết hạn). Mọi trang gọi API bằng đường dẫn tương đối (`api/...`) nên không cần cấu hình địa chỉ.

```
hub/                                   (workflow: .github/workflows/hub.yml ở gốc repo tool)
└── frontend/
    ├── index.html, admin/, study-quiz/, file-transfer/, pdf-tools/   trang HTML (điểm vào)
    ├── src/
    │   ├── shared/                    thanh trên, màu, đăng nhập dùng chung
    │   ├── home/  admin/              trang chủ, quản trị (JS thuần)
    │   └── study-quiz/  file-transfer/  pdf-tools/   React 19 của từng công cụ
    ├── test/file-transfer.test.js       npm test: giao thức Chuyển file (không cần trình duyệt)
    └── vite.config.js                 6 trang, proxy API khi chạy thử
```

## Trang quản trị `/admin/`

Một giao diện cho mọi service. Tài khoản ADMIN mở từ menu tài khoản trên thanh trên (*Trang quản trị*); người khác chỉ
thấy thông báo không có quyền. Dữ liệu lấy từ API `/api/admin/**` của từng service qua gateway; gateway và service đều
chặn nếu không phải ADMIN.

| Mục | API | Làm được |
|---|---|---|
| Tổng quan | cả 3 service | Số tài khoản theo vai trò, phiên đang hoạt động, số liệu Thẻ ôn tập, số file + dung lượng kho |
| Người dùng | `/user-service/api/admin/users` | Tìm, lọc vai trò, tạo tài khoản, sửa tên / vai trò, khoá, đặt lại mật khẩu, xem + đăng xuất phiên, xoá |
| Phiên đăng nhập | `/user-service/api/admin/sessions` | Mọi phiên đang hoạt động, đăng xuất từng phiên |
| Kho file | `/file-transfer/api/admin/files` | Tên, chủ, dung lượng, hạn của file trên R2; xoá file (không có link tải) |

Không hiển thị nội dung của người dùng. Service nào đang tắt thì chỉ phần của service đó báo lỗi. Thao tác không hoàn
tác được (xoá tài khoản, xoá file, đăng xuất phiên) đều hỏi xác nhận trước.

## Tiếng Nhật `/japanese/`

Nghe hiểu sách *Minna no Nihongo II – Choukai Tasuku 25*: mỗi bài có audio, script furigana sáng lên theo câu đang đọc
(bấm câu để nhảy tới, lặp câu, thanh trượt tốc độ, ẩn script; khung script tự cuộn theo câu đang đọc), bài tập chọn đáp án
và chấm theo đáp án cuối sách. Trang rộng hơn các công cụ khác (`--max: 1760px`), 3 cột: đề | ví dụ + câu hỏi | nghe.

Site thật **bắt buộc đăng nhập**: bài học tải từ R2 qua link ký sẵn của service japanese, bài làm lưu trên trình duyệt rồi
gửi vào tài khoản (`src/japanese/api.js`), kèm lịch sử các lần Kiểm tra. `npm run dev` không cần đăng nhập.

Dữ liệu nằm ở `japanese/data/choukai/<bài>/` (**không commit** vì `**/data/` bị gitignore, và **không vào bản build**):
`lesson.json` (script, bài tập, đáp án; chép tay từ sách scan), `A-01.mp3`…, ảnh hình bài tập. Tạo bằng:

```
pip install pymupdf faster-whisper imageio-ffmpeg pykakasi
python -I tools/choukai/prepare.py 26 --book "<thư mục có Nghe hiểu.pdf và thư mục file nghe>"
```

Script chuyển WMA → MP3, cắt hình từ PDF (toạ độ trong `CROPS`) rồi cho Whisper nghe và ghép với script sách để ghi
`start`/`end` từng câu (câu không khớp được thì đánh dấu `guess`). Máy ít RAM hoặc ổ C gần đầy thì thêm `--model base` (nhẹ hơn, vẫn khớp
~80–90%) và đặt `HF_HOME` sang ổ khác để model không tải vào C. Khoảng lặng dài mà Whisper bỏ sót sẽ được nghe lại riêng. **Từ vựng trong script**: từ có gạch chân chấm mờ (chế độ Chữ / Furigana); bấm vào hiện nghĩa, loại từ, nút đọc (giọng đọc
tiếng Nhật của trình duyệt) và **+ Flashcard**. Đang phát audio thì chỉ hiện nghĩa; audio đang dừng thì đọc luôn từ đó.
+ Flashcard (`src/japanese/deck.js`, `words.jsx`): chọn một bộ flashcard của mình (hoặc được chia sẻ quyền sửa) trong
Thẻ ôn tập, hoặc tạo bộ mới (gợi ý tên "Tiếng Nhật – Từ của tôi"); bộ vừa chọn được nhớ (`localStorage['jp-flashcard-set']`)
và tick sẵn lần sau. Thẻ: mặt trước `từ（cách đọc）`, mặt sau nghĩa, giải thích là câu trong script; từ đã có trong bộ thì không thêm lại.

Dữ liệu từ: `pip install fugashi unidic-lite` rồi `python -I tools/choukai/prepare.py 26 --steps words` (tách từ bằng
UniDic, nghĩa lấy từ `tools/choukai/vocab-vi.json`: `"từ": "nghĩa"`, `"26:từ"` nghĩa riêng một bài, `"-"` không gạch chân).
Từ chưa có nghĩa được ghi vào `tools/choukai/vocab-todo.json` để bổ sung rồi chạy lại.

Đưa lên site: `python -I tools/choukai/prepare.py 26 --steps upload` (đẩy cả `data/choukai` lên R2, thư mục
`library/japanese/choukai/`; cần `pip install boto3` và khoá `R2_*`).

## Edit file `/pdf-tools/`

Giao diện riêng cho [Stirling-PDF](../stirling-pdf/README.md): trình duyệt gọi `api/v1/<công cụ>` (multipart, file ở
trường `fileInput`) → gateway (bắt đăng nhập, chỉ cho các công cụ trong `PDF_TOOLS`) → Stirling. Giao diện gốc của
Stirling không bao giờ lộ ra.

Mỗi công cụ là một mục trong `src/pdf-tools/tools.js` (đường dẫn API, loại file, gửi chung một lần hay từng file, tham số
cố định, các tuỳ chọn hiện cho người dùng). Thêm công cụ: thêm mục ở đó **và** đường dẫn vào `PDF_TOOLS` trong
`gateway/.../RoutesConfig.java` **và** `JobService.TOOLS` của file-transfer; tham số xem trong Swagger của Stirling. File
kết quả chỉ nằm trong trang (tải về bằng nút *Tải về*), không lưu trên máy chủ.

Một số công cụ làm hẳn trên trình duyệt, không cần đăng nhập, file không gửi đi: *Sửa PDF* (`EditPdf.jsx`), nhóm
*Trang và bố cục* (`pdfOps.js`) và *Bôi đen bằng tay* (`RedactBox.jsx` + `redact.js`: kéo ô trên trang PDF hoặc ảnh; trang
PDF có ô được vẽ lại thành ảnh với ô đã phủ nên không còn chữ bên dưới, trang không có ô giữ nguyên; ảnh ra cùng cỡ,
bỏ EXIF).

Tài khoản đã xác minh (`VERIFIED_USER` / `ADMIN`, kho R2 của file-transfer đang bật) có thêm (`src/pdf-tools/MyFiles.jsx`):
- **Chạy nền, lưu vào File của tôi** ở công cụ chạy trên máy chủ: form được gửi tới `/file-transfer/api/jobs` thay vì
  Stirling; file-transfer chạy nó trên Stirling rồi lưu kết quả vào My file với thời gian lưu đã chọn. Đóng tab vẫn chạy;
  lỗi thì có email (xem [file-transfer](../file-transfer/backend/README.md#chạy-nền-cho-edit-file-apijobs)).
- **Lưu vào File của tôi** trên mỗi kết quả: tải file từ trình duyệt lên R2 như My file.

## Chạy thử

```bash
cd frontend
npm install
npm run dev          # http://localhost:5170  (/, /admin/, /study-quiz/, /file-transfer/, /pdf-tools/)
npm test             # test giao thức Chuyển file
npm run build        # ra dist/
```

API khi chạy thử đi thẳng tới backend ở cổng mặc định (study-quiz 8010, user-service 8002,
file-transfer 8030, Stirling-PDF 8050) — chỉ cần chạy backend của trang đang thử. Muốn đi qua gateway như trên VPS (kiểm tra token, admin):
chạy thêm gateway (`gateway/`, cổng 8000) rồi

```bash
GATEWAY_URL=http://127.0.0.1:8000 npm run dev
```

## Deploy (GitHub Actions)

Workflow `.github/workflows/hub.yml` (gốc repo `tool`) chạy khi push lên `main` có thay đổi trong `hub/` (trừ `.md`)
hoặc bấm *Run workflow*:
`npm ci` + `npm test` + `npm run build` trên GitHub → kiểm tra đủ 6 trang → chép lên VPS vào
`/var/www/toolbox/releases/<bản>` → đổi liên kết `/var/www/toolbox/current` sang bản mới (nginx phục vụ
`current`, đổi tức thì, không cần reload). Giữ 5 bản gần nhất; quay về bản trước bằng cách trỏ lại `current`.

| Loại | Tên | Mặc định |
|---|---|---|
| Secret (bắt buộc) | `ORACLE_HOST`, `ORACLE_SSH_KEY` | |
| Secret | `ORACLE_USER`, `ORACLE_PORT` | `ubuntu`, `22` |
| Variable | `WEB_ROOT` | `/var/www/toolbox` |

Giao diện không có biến môi trường nào khác. Secrets / Variables đặt **một lần cho cả repo `tool`** (Settings → Secrets and variables → Actions); bảng đầy đủ ở [README gốc](../README.md#deploy-tự-động-github-actions).

**Chuẩn bị VPS một lần** (xem đầu file `gateway/deploy/nginx-host.conf`):

```bash
sudo mkdir -p /var/www/toolbox && sudo chown ubuntu: /var/www/toolbox
# nginx: kaidz.xyz -> root /var/www/toolbox/current, API cùng tên miền -> gateway 127.0.0.1:8000
```

Thứ tự lần đầu chuyển sang cách mới: deploy gateway (chỉ còn định tuyến API) và hub, đổi nginx theo
`gateway/deploy/nginx-host.conf`, rồi deploy lại study-quiz (tự xoá container giao diện cũ cổng 8082).
