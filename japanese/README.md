# Tiếng Nhật (japanese)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Luyện nghe hiểu N4 (Minna no Nihongo II, Choukai Tasuku 25): audio + script chạy theo câu, bài tập trong sách, chấm theo
đáp án cuối sách. **Bắt buộc đăng nhập** trên site thật: tiến độ lưu vào tài khoản, học được trên nhiều máy.

- **Backend** (`backend/`): Spring Boot 3.5, Java 21, PostgreSQL (database `japanese`), cổng **8020**; gateway chuyển
  `/japanese/api/**` vào đây.
- **Giao diện**: `hub/frontend/src/japanese/` (trang `/japanese/`), nginx phục vụ file tĩnh.
- **Bài học** (JSON, mp3, ảnh): Cloudflare R2, bucket của file-transfer, thư mục `library/japanese/choukai/`. Tạo bằng
  `hub/frontend/tools/choukai/prepare.py`, đẩy lên bằng `--steps upload`. Bucket vẫn private: service ký link GET cho
  người đã đăng nhập.

```
Trình duyệt ──► /japanese/api/library/sign   ─► japanese ─► { path: link R2 ký sẵn (≥ 1 giờ) }
           ──► link R2 (fetch JSON, <audio>, <img>) thẳng tới R2, không qua VPS
           ──► /japanese/api/progress/**     ─► japanese ─► PostgreSQL
```

## API

Mọi đường dẫn trừ `/api/config` cần token của user-service (`Authorization: Bearer …`). Mỗi người chỉ thấy dữ liệu của mình.

| Method | Đường dẫn | Việc |
|---|---|---|
| `GET` | `/api/config` | `{ authUrl, media }` (công khai; dùng làm health check) |
| `POST` | `/api/library/sign` | `{ "paths": ["choukai/index.json", "choukai/26/A-01.mp3"] }` → `{ "urls": { path: link } }`. Tối đa 100 file; đường dẫn chỉ gồm chữ, số, `_ - .` (không `..`) |
| `GET` | `/api/progress/{course}` | Mọi bài tập đã lưu của khoá (`choukai`): `[{ lesson, section, picks, checked, ok, all, at }]` |
| `PUT` | `/api/progress/{course}/{lesson}/{section}` | Lưu đáp án `{ picks, checked, ok, all, at }`. `at` (ms) = lúc người dùng sửa: bản cũ hơn bản đang lưu bị bỏ qua (gửi trễ từ máy khác / hàng đợi offline) |
| `POST` | `/api/progress/{course}/{lesson}/{section}/attempts` | Một lần bấm **Kiểm tra** `{ picks, ok, all }` → lịch sử |
| `GET` | `/api/progress/{course}/{lesson}/{section}/attempts` | Lịch sử, mới nhất trước (giữ tối đa `MAX_ATTEMPTS_PER_SECTION` lần) |

Chấm điểm làm trên trình duyệt (`hub/frontend/src/japanese/answers.js`); server lưu điểm được gửi lên.

## Dữ liệu

| Bảng | Khoá | Nội dung |
|---|---|---|
| `jp_answer` | user_id, course, lesson, section | `picks` (JSON đúng như giao diện giữ), `checked`, `score_ok`, `score_all`, `updated_at` |
| `jp_attempt` | id (UUID v8) | user_id, course, lesson, section, `picks`, `score_ok`, `score_all`, `created_at` |

Bảng do Hibernate tạo (`ddl-auto=update`).

## Giao diện lưu tiến độ thế nào

Trình duyệt lưu trước (`localStorage`: `jp-choukai-<bài>`, hàng đợi `jp-choukai-queue`), gửi lên ~1,5 giây sau lần sửa cuối
và khi rời tab. Lúc đăng nhập: tải tiến độ của tài khoản về, mỗi bài tập bên nào sửa sau thì thắng; phần làm khi chưa đăng
nhập được đưa vào tài khoản. Đăng nhập tài khoản khác trên cùng trình duyệt: dữ liệu cũ trên máy bị xoá trước khi tải về.

`npm run dev` (không cần đăng nhập): bài học đọc thẳng từ `hub/frontend/japanese/data/`, tiến độ chỉ ở trình duyệt cho tới khi đăng nhập.

## Chạy trên máy

Cần JDK 21, Maven; PostgreSQL có database + role `japanese` (hoặc chỉ chạy test, dùng H2).

```bash
cd backend
DB_HOST=localhost DB_PASSWORD=... R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... mvn spring-boot:run
mvn test      # test tích hợp (H2 trong bộ nhớ)
```

Giao diện: `hub/frontend` → `npm run dev`, mở `http://localhost:5170/japanese/` (vite chuyển `/japanese/api` tới `:8020`).

## Deploy

GitHub Actions [`.github/workflows/japanese.yml`](../.github/workflows/japanese.yml): chạy khi `japanese/` thay đổi (hoặc *Run workflow*),
test + build jar, chép lên VPS vào `/home/ubuntu/app/japanese`, chạy `deploy/docker-compose.vps.yml`, lỗi thì quay về bản trước.

Một lần trước khi deploy:

1. Tạo database + role `japanese` (xem [postgres/README.md](../postgres/README.md)), đặt secret **`JAPANESE_DB_PASSWORD`**.
2. R2: mặc định dùng chung secret `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` và `R2_BUCKET` của file-transfer.
   Muốn token riêng (chỉ đọc là đủ): `JAPANESE_R2_ACCESS_KEY_ID`, `JAPANESE_R2_SECRET_ACCESS_KEY`, biến `JAPANESE_R2_BUCKET`.
3. CORS của bucket cho phép `GET`, `HEAD` từ tên miền của site (trình duyệt `fetch` JSON bài học thẳng từ R2).
   Lifecycle rule của file-transfer chỉ áp cho tiền tố `files/`, không đụng `library/`.
4. Deploy lại **gateway** (route `/japanese/api/**`) và cập nhật nginx (`gateway/deploy/nginx-host.conf`: thêm `japanese`
   vào dòng `location ~ ^/(…)/api/`), rồi **hub**.

Kiểm tra trên VPS: `curl -s http://127.0.0.1:8020/api/config` → `{"authUrl":"/user-service","media":true}`.
