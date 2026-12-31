# Tiếng Nhật (japanese)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

## Giáo trình Honsatsu đầy đủ

Tab **Giáo trình** có bài mẫu **34**, mở `/japanese/#hon-34-models`: mẫu câu, hội thoại CD25, luyện B1–6/C1–3 và 問題1–8 (19 mục). Không có Tổng quan, khối 例文 hoặc Luyện A. Có furigana, luyện theo vai, lưu câu trả lời, chấm bài có đáp án xác định và lưu bản viết của bài mở để tự đối chiếu. Không tracking hoàn thành hoặc hiển thị thanh 0/19. Các bài nhiều tranh dùng 25 ảnh câu hỏi và 6 ảnh ví dụ riêng, gắn đúng từng câu.

Các ô chọn được chấm đúng/sai. Ô tự gõ có đáp án sẽ hiện đáp án trong sách để đối chiếu sau khi bấm **Kiểm tra**. Trong Luyện tập và Bài tập của Giáo trình, có thể làm lại riêng một câu trong khi giữ các câu đã kiểm tra khác.

Hai bài nghe 問題1/2 nằm trong **Giáo trình → Bài tập** và dùng bài làm, điểm, thời điểm của `course=mondai`. Liên kết cũ `#mon-<bài>-<mục>` mở bài nghe tương ứng. Dữ liệu sách nằm ở `hub/frontend/japanese/data/honsatsu/` trên máy và `library/japanese/honsatsu/` trên R2.

Kaiwa CD25 xuất sẵn thời điểm từng dòng vào JSON R2 (`publishTiming`), hiện mốc bắt đầu–kết thúc trên player; bản admin sửa trong database được ưu tiên. Nhờ vậy hội thoại vẫn nhảy câu khi chưa có timing trong DB.

Chuẩn bị từ `hub/frontend`:

```powershell
python -X utf8 tools/honsatsu/prepare.py 34 --book "C:/Users/ptvvu/OneDrive/Máy tính/N4" --steps audio,images
python -X utf8 tools/honsatsu/prepare.py 34 --steps align,words,validate,db
```

Khi xuất bản, upload bộ `honsatsu` bằng `--steps upload`, nạp `japanese/data/honsatsu.sql` vào PostgreSQL và bảo đảm `mondai/34` cùng đáp án/thời điểm đã tồn tại. Build frontend không tự upload dữ liệu hoặc nạp SQL. Quy trình nhập bài và định dạng chi tiết: [skill Honsatsu](../.claude/skills/honsatsu-lesson/SKILL.md).

## Từ vựng theo từng bài

Tab **Từ vựng** trình bày phần I của sách *Bản dịch và Giải thích Ngữ pháp — Tiếng Việt*, bài 26–50, dưới dạng bảng chữ với cách đọc, chữ Hán và nghĩa tiếng Việt. Từ bổ sung cho hội thoại và bài đọc có nhóm riêng. Có 1.137 nút loa dùng giọng Nhật của trình duyệt và thanh âm lượng chung cho tab.

Dữ liệu JSON ở `hub/frontend/japanese/data/vocabulary/` (không commit), R2 `library/japanese/vocabulary/`. Từ `hub/frontend`, chạy `python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps validate` để kiểm tra dữ liệu. Khi xuất bản, dùng `--steps upload` để đẩy JSON lên R2. [Skill từ vựng](../.claude/skills/vocabulary-lesson/SKILL.md)

### Bài 33–40 · Học và ôn từ

Mỗi bài có năm chặng học, bảng tra cứu và tiến độ theo tài khoản. Khi mất mạng, trình duyệt lưu tiến độ cục bộ rồi gửi lại. API GET và PUT tại `/japanese/api/vocab-progress/<bài>` lưu trạng thái có phiên bản trong PostgreSQL. Âm lượng lưu riêng trên từng thiết bị.

Bài 33 dùng dữ liệu luyện đóng gói cùng frontend. Bản phát hành Bài 34–40 đọc `vocabulary/<bài>/practice-v1.json` qua API ký link R2. Dữ liệu luyện nằm ở `hub/frontend/src/japanese/practice-lessons/`. Thư mục `tools/vocabulary/practice/` chứa câu biên soạn, dùng với `build_practice_lessons.py` để tái tạo JSON từ bảng từ vựng cục bộ.

Bài luyện dùng giọng Kokoro jf_alpha. Audio Bài 33 có clip làm sẵn trong `hub/frontend/public/jp33/`. Các câu chưa có clip được đọc qua POST `/japanese/api/alpha`. Backend xác thực người dùng rồi chuyển câu Nhật sang tiến trình Alpha nội bộ. Workflow phát hành backend lấy tệp model trong `library/japanese/vocabulary/models/alpha-v1/` trên R2.

Vite chạy bộ tạo giọng cục bộ từ `tmp/jp33`. Có thể đặt `KAI_ALPHA_DIRECTORY` và `KAI_ALPHA_PYTHON`. Để thử thu mic trực tiếp trên máy, đặt `KAI_ASR_DIRECTORY` trỏ đến thư mục TinyASR và chạy Vite qua loopback; ở môi trường thiếu cầu nối nhận diện, phần luyện hỗ trợ gõ câu thay mic.

## Sửa nội dung trên web

Tài khoản `ADMIN` có nút **Sửa nội dung đề** ở bài Giáo trình (kể cả bài nghe), Nghe hiểu và Đọc hiểu. Trong Từ vựng, nút **Sửa JSON từ vựng** mở danh sách mục từ theo hai trang nguồn. Thay đổi được lưu vào `lesson.json` đang dùng trên R2 qua backend Tiếng Nhật. Khóa R2 của backend cần quyền đọc và ghi.

Giao diện sửa chữ đề, hướng dẫn, câu hỏi, đoạn đọc và lời thoại có sẵn. ID câu, dữ liệu chấm điểm và thời điểm audio nằm ngoài các trường có thể sửa. Khi sửa văn bản đã gắn từ tra cứu, vị trí từ tra cứu cũ của đoạn đó được bỏ để tránh trỏ sai sau khi chữ dịch chuyển.

Máy chủ kiểm tra phiên bản trước khi ghi để phát hiện sửa đồng thời. Lệnh upload từ máy dùng JSON trong workspace, nên cần đồng bộ bản sửa trên R2 về dữ liệu nguồn trước khi upload lại cùng bài.

## Nghe và đọc bổ trợ

Luyện nghe hiểu N4 (Minna no Nihongo II, Choukai Tasuku 25): audio + script chạy theo câu, bài tập trong sách, chấm theo
đáp án cuối sách. **Bắt buộc đăng nhập** trên site thật: tiến độ lưu vào tài khoản, học được trên nhiều máy.

- **Backend** (`backend/`): Spring Boot 3.5, Java 21, PostgreSQL (database `japanese`), cổng **8020**; gateway chuyển
  `/japanese/api/**` vào đây.
- **Giao diện**: `hub/frontend/src/japanese/` (trang `/japanese/`), nginx phục vụ file tĩnh.
- **Bài học** (JSON, mp3, ảnh): Cloudflare R2, bucket của file-transfer, thư mục `library/japanese/choukai/`. Tạo bằng
  `hub/frontend/tools/choukai/prepare.py`, đẩy lên bằng `--steps upload`. Bucket vẫn private: service ký link GET cho
  người đã đăng nhập. `lesson.json` trên R2 **không có đáp án** (trừ câu ví dụ) và **không có thời điểm từng câu**.
- **Khóa học** (`{course}` trong API, cột `course`): `choukai` = Nghe hiểu, `dokkai` = Đọc hiểu (`library/japanese/dokkai/`,
  tạo bằng `hub/frontend/tools/dokkai/prepare.py`, đáp án nạp bằng `dokkai.sql`; không có thời điểm câu).
- **Đáp án và thời điểm câu**: chỉ nằm trong PostgreSQL (`jp_key`, `jp_timing`), nạp bằng file SQL mà `prepare.py`
  ghi ra (`--steps upload` hoặc `--steps db` → `hub/frontend/japanese/data/choukai.sql`). Chạy trên VPS:
  `docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < choukai.sql`. Đáp án luôn được ghi đè;
  thời điểm câu chỉ thêm mục chưa có (giữ phần admin đã chỉnh), `--steps db --force` thì ghi đè.

```
Trình duyệt ──► /japanese/api/library/sign   ─► japanese ─► { path: link R2 ký sẵn (≥ 1 giờ) }
           ──► link R2 (fetch JSON, <audio>, <img>) thẳng tới R2, không qua VPS
           ──► /japanese/api/progress/**     ─► japanese ─► PostgreSQL
           ──► /japanese/api/grade/**        ─► japanese ─► chấm với jp_key, lưu lịch sử
           ──► /japanese/api/timing/**       ─► japanese ─► jp_timing (ghi: chỉ ADMIN)
```

## API

Mọi đường dẫn trừ `/api/config` cần token của user-service (`Authorization: Bearer …`). Mỗi người chỉ thấy dữ liệu của mình.

| Method | Đường dẫn | Việc |
|---|---|---|
| `GET` | `/api/config` | `{ authUrl, media }` (công khai; dùng làm health check) |
| `POST` | `/api/library/sign` | `{ "paths": ["choukai/index.json", "choukai/26/A-01.mp3"] }` → `{ "urls": { path: link } }`. Tối đa 100 file; đường dẫn chỉ gồm chữ, số, `_ - .` (không `..`) |
| `GET` | `/api/progress/{course}` | Mọi bài tập đã lưu của khoá (`choukai`): `[{ lesson, section, picks, checked, ok, all, at }]` |
| `PUT` | `/api/progress/{course}/{lesson}/{section}` | Lưu đáp án `{ picks, checked, ok, all, at }`. `at` (ms) = lúc người dùng sửa: bản cũ hơn bản đang lưu bị bỏ qua (gửi trễ từ máy khác / hàng đợi offline). Đã kiểm tra thì server tự chấm lại, `ok`/`all` gửi lên chỉ dùng khi bài chưa có đáp án trên server |
| `POST` | `/api/grade/{course}/{lesson}/{section}` | Chấm `{ picks, record }` → `{ ok, all, items }`; `items[i]` = `null` (câu ví dụ) hoặc mỗi ô một `{ right, answer }` (`null` = không chấm). `record: true` = một lần bấm **Kiểm tra**, thêm vào lịch sử. 404 nếu bài chưa có đáp án |
| `GET` | `/api/progress/{course}/{lesson}/{section}/attempts` | Lần kiểm tra gần nhất của mỗi mục, trả về mảng có tối đa một phần tử |
| `GET` | `/api/timing/{course}/{lesson}` | Thời điểm từng câu script: `[{ section, lines: { "3": [12.3, 15.8] }, at }]` |
| `PUT` | `/api/timing/{course}/{lesson}/{section}` | **Chỉ ADMIN** (claim `role` của token): `{ "lines": { "0": [0, 4.2], … } }` thay toàn bộ thời điểm câu của mục |

Chấm điểm làm trên server (`GradeService`), cùng luật với `hub/frontend/src/japanese/answers.js` (bản `npm run dev`
chấm tại chỗ bằng file này vì không có service): sửa luật thì sửa cả hai.

## Dữ liệu

| Bảng | Khoá | Nội dung |
|---|---|---|
| `jp_answer` | user_id, course, lesson, section | `picks` (JSON đúng như giao diện giữ), `checked`, `score_ok`, `score_all`, `updated_at` |
| `jp_attempt` | id (UUID v8) | user_id, course, lesson, section, `picks`, `score_ok`, `score_all`, `created_at` |
| `jp_key` | course, lesson, section | `items`: đáp án từng câu (JSON, nạp từ `choukai.sql`) |
| `jp_timing` | course, lesson, section | `lines`: `{ "<câu>": [start, end] }`, `updated_by` (admin; toàn số 0 = nạp từ SQL), `updated_at` |

Bảng do Hibernate tạo (`ddl-auto=update`).

## Giao diện lưu tiến độ thế nào

Trình duyệt lưu trước (`localStorage`: `jp-choukai-<bài>`, hàng đợi `jp-choukai-queue`), gửi lên khoảng 2 giây sau lần sửa cuối
và khi rời tab. Lúc đăng nhập: tải tiến độ của tài khoản về, mỗi bài tập bên nào sửa sau thì thắng; phần làm khi chưa đăng
nhập được đưa vào tài khoản. Đăng nhập tài khoản khác trên cùng trình duyệt: dữ liệu cũ trên máy bị xoá trước khi tải về.

`npm run dev` (không cần đăng nhập): bài học đọc thẳng từ `hub/frontend/japanese/data/`, tiến độ chỉ ở trình duyệt cho tới khi đăng nhập.

## Chạy trên máy

Giáo trình Honsatsu có bài **26–50**. Hai bài nghe 問題1/2 dùng lại course `mondai`, nên bài làm đã lưu xuất hiện trong Giáo trình.

Chuẩn bị dữ liệu từ `hub/frontend` (nội dung sách trong `japanese/data/` bị Git bỏ qua):

```powershell
python -X utf8 tools/honsatsu/prepare.py 26-33 --steps validate,db
python -X utf8 tools/honsatsu/prepare.py 26-33 --steps upload
```

Lệnh upload chạy một lần cho cả cây Honsatsu, bỏ qua file không đổi và không xóa file R2 dư. SQL chung ở `hub/frontend/japanese/data/honsatsu.sql`; nạp vào PostgreSQL để dùng đáp án trên production. Hội thoại có timing trong JSON, không cần chờ nạp SQL để bấm câu tua audio. Xem quy trình và trang sách trong [skill Honsatsu](../.claude/skills/honsatsu-lesson/SKILL.md).

Cần JDK 21, Maven; PostgreSQL có database + role `japanese` (hoặc chỉ chạy test, dùng H2).

```bash
cd backend
DB_HOST=localhost DB_PASSWORD=... R2_ACCOUNT_ID=... R2_BUCKET=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... mvn spring-boot:run
mvn test      # test tích hợp (H2 trong bộ nhớ)
```

Giao diện: `hub/frontend` → `npm run dev`, mở `http://localhost:5170/japanese/` (vite chuyển `/japanese/api` tới `:8020`).

## Deploy

### Góp ý trợ từ trong Giáo trình

Backend có profile `kai-nihongo` đọc đề chữ trên R2 và ghép các ô đã nhập trước khi gọi Kai Nihongo. Bài chỉ có ảnh, đề thiếu dữ kiện hoặc R2 tạm thời không đọc được vẫn dùng phần đối chiếu đáp án hiện có. Góp ý từng ô hiển thị cùng kết quả kiểm tra. Điểm trắc nghiệm giữ cách tính hiện hành.

Từ điển Sudachi trên VPS được dùng chung cho phân tích câu và chuyển kanji thành cách đọc.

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

Khi có ô chữ được nhập, backend lấy section một lần cho yêu cầu chấm. Kai nhận instructionJa, nhãn ô và prompt. Với hội thoại, có thể khai báo thêm items[].turns (tối đa 12 chuỗi, thứ tự từ cũ tới mới) và items[].referent (NEAR_REPORTER, NEAR_LISTENER, AWAY_FROM_BOTH hoặc UNSPECIFIED). Đề có dấu …… được phân tích trực tiếp trong các mẫu hỗ trợ. Trường review.start/end dùng chỉ số UTF-16 trên câu trả lời gốc. GRAMMAR_MISMATCH và MEANING_CHANGED là gợi ý để tự đối chiếu.

### Nhập câu bằng mic trong Giáo trình

Backend profile kai-nihongo nhận WAV tại POST /api/transcribe?form=kana hoặc form=kanji. Endpoint cần đăng nhập. Đoạn thu tối đa 30 giây, backend xử lý một lượt mỗi lúc. Âm thanh được dùng để nhận dạng rồi dọn khỏi thư mục tạm, không ghi vào lịch sử. Nút mic điền văn bản vào ô đang thu và giữ thao tác Kiểm tra như cũ.

Chạy local với KAI_DICTIONARY và KAI_ASR_DIRECTORY trỏ tới thư mục cài bởi tools/tinyasr.ps1 trong repo kai-nihongo. Để phát hành, tạo tag v2.1.0 trong repo đó trước khi push tool. Workflow Japanese đóng gói executable ARM64, model Nhật và VAD cho VPS hiện tại.
