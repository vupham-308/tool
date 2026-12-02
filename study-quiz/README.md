# Thẻ Ôn Tập (study-quiz)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

Công cụ học bộ thẻ trong bộ **Hộp đồ nghề**: thẻ "Key – Đáp án" và câu trắc nghiệm tự soạn, học bằng lật thẻ,
trắc nghiệm, bài kiểm tra. Đăng nhập (qua user-service) để lưu bộ thẻ và tiến độ lên tài khoản, xem lịch sử các lượt
học và chia sẻ bộ cho tài khoản khác.

- **Backend** (`backend/`): Spring Boot 3.5, Java 21, PostgreSQL — API bộ câu hỏi, tiến độ, lịch sử, chia sẻ; tách văn bản dán vào thành thẻ.
- **Giao diện** không nằm ở thư mục này: React 19 + Vite trong frontend chung của bộ công cụ
  (`hub/frontend/src/study-quiz/`, trang `/study-quiz/`), nginx phục vụ file tĩnh.
- Repo này chỉ là **API**, cổng **8010**; gateway chuyển `/study-quiz/api/**` vào đây.

Chi tiết API, bảng dữ liệu, biến môi trường: [backend/README.md](backend/README.md).

## Tính năng

**Bắt buộc đăng nhập** (chưa đăng nhập thì trang chỉ hiện yêu cầu đăng nhập; không có bộ mẫu, không lưu trên trình duyệt).
Mọi bộ thẻ và tiến độ nằm trong tài khoản (PostgreSQL), học được trên nhiều máy.

- Hai tab nhỏ **Flashcard** / **Quiz** ở đầu trang: mỗi bộ thuộc một loại (chọn khi tạo), mỗi tab chỉ liệt kê bộ của loại đó.
  - Flashcard: thẻ ghi nhớ, trắc nghiệm (đáp án lấy từ thẻ khác), kiểm tra (trắc nghiệm / đúng-sai / tự luận), danh sách thẻ, lịch sử.
  - Quiz: làm bài, kiểm tra, danh sách câu hỏi, lịch sử.
- Phần nhập chỉ hiện khi bấm **+ Thêm mới** (kèm Tạo bộ trống / Quay lại):
  - Flashcard: dán văn bản "Key - Đáp án" (dấu phân cách có sẵn hoặc tự gõ), bảng chép từ Word / Excel, lấy từ Quizlet.
  - Quiz: JSON `[{ "question": "...", "choices": [...], "answer": "..." }]` (answer: nội dung, chữ cái hoặc mảng nếu
    nhiều đáp án đúng; không có `choices` thì thành thẻ Key – Đáp án). JSON được đọc ngay trên trình duyệt
    (`hub/frontend/src/study-quiz/flashcards/jsonImport.js`).
- Câu trắc nghiệm tự soạn: 2–20 đáp án, một hoặc nhiều đáp án đúng; **giải thích** và **lý thuyết** (đều không bắt buộc),
  hiện sau khi trả lời (lý thuyết là mục thu gọn "Xem lý thuyết").
- Lịch sử: mỗi lần đặt lại tiến độ lưu thành một lượt, xem lại từng câu.
- Làm bài / Kiểm tra có **danh sách câu** ở thanh bên trái (ô số theo trạng thái: chưa làm, đã làm, đúng, sai, có cờ;
  bấm để nhảy tới câu). Trên điện thoại thu thành thanh "Danh sách câu" bấm mở.
- **Gắn cờ** câu để xem lại (nút ⚑ hoặc phím F): cờ của riêng mỗi người, lưu ngay, giữ khi đặt lại tiến độ.
  Lọc "Chỉ câu có cờ" khi làm bài, kiểm tra, học cả folder.
- **Bộ con** (tab "Bộ con" của một bộ): chọn nhanh câu sai, câu có cờ, cả hai, hoặc tick tuỳ ý. Bộ con chỉ lưu danh
  sách câu của bộ cha: nội dung luôn theo bộ cha (không sửa câu ở bộ con, câu bị xoá ở bộ cha tự rời bộ con), còn
  tiến độ, cờ và lịch sử là **riêng** của bộ con. Bộ con chỉ của người tạo, chỉ mở từ bộ cha (`#sub/<id>`), không
  có trong thư viện / folder; mất quyền xem bộ cha thì bộ con cũng mất.
- **Thư viện** là màn đầu của mỗi tab: các folder, bộ của tôi, bộ được chia sẻ; tìm kiếm, sắp xếp. Mở bộ thì vào màn học
  (nút ← Thư viện để quay lại). Đường dẫn: `#lib`, `#col/<id>`, `#col/<id>/study`, các tab học `#quiz`, `#test`…
- **Folder** (API `/api/collections`): gom nhiều bộ cùng loại; một bộ nằm được trong nhiều folder. **Học cả folder**: chọn bộ, tất cả / chỉ câu chưa
  thuộc, giới hạn N câu ngẫu nhiên; kết quả mỗi câu lưu vào tiến độ của bộ gốc.
- Chia sẻ bộ hoặc cả folder cho tài khoản khác theo email (email phải có tài khoản), quyền **Chỉ xem** / **Được sửa**. Chia sẻ folder chỉ chuyển tiếp
  các bộ của chính chủ folder (bộ người khác chia sẻ cho bạn hiện là "Bộ không mở được" với người nhận).
- Chưa có bộ nào ở tab đang xem: hiện "Chưa có bộ thẻ nào" / "Chưa có bộ câu hỏi nào" kèm nút + Thêm mới.
- Bộ thẻ còn sót trên trình duyệt từ phiên bản cũ (chế độ khách trước đây): sau khi đăng nhập có nút đưa lên tài khoản.

Quy tắc chính:

- Mỗi người chỉ thấy bộ của mình và bộ được chia sẻ; bộ khác trả 404. Tiến độ và lịch sử luôn là của riêng mỗi người,
  chủ bộ không xem được tiến độ của người được chia sẻ.
- Sửa bộ chỉ lưu khi bấm **Lưu** (hoặc Ctrl+S); hai người cùng sửa thì người lưu sau nhận thông báo và tải lại bản mới nhất (409),
  không ghi đè lẫn nhau.
- Tiến độ được giữ trong hàng đợi của trình duyệt rồi gửi gộp (mỗi 30 giây, đủ 50 câu, hoặc khi rời tab): mất mạng
  hay tải lại trang không mất kết quả.
- Thu hồi quyền / rời bộ **xoá vĩnh viễn** tiến độ và lịch sử của người đó với bộ (giao diện hỏi xác nhận trước).
- Câu trắc nghiệm chọn nhiều chỉ tính đúng khi chọn đủ mọi đáp án đúng và không chọn thừa (máy chủ tự chấm lại).

## Kiến trúc

```
Trình duyệt
  │  /study-quiz/            ──► nginx: file tĩnh của hub/frontend (giao diện chung của bộ công cụ)
  │  /study-quiz/api/…       ──► gateway :8000 ──► backend (Spring Boot, thư mục này) 127.0.0.1:8010 ──► PostgreSQL
  │  /user-service/…         ──► gateway :8000 ──► user-service (đăng nhập, cấp JWT) 127.0.0.1:8002
  │
  └─ token JWT của user-service gửi kèm mỗi request /api/sets/**; backend tự kiểm tra chữ ký bằng
     khoá công khai (GET /.well-known/jwks.json của user-service), không gọi user-service mỗi request.
```

Cấu hình nginx cho cả bộ công cụ: `gateway/deploy/nginx-host.conf`.

## Cấu trúc thư mục

```
study-quiz/
├── backend/                          Spring Boot (API), kiến trúc MVC
│   ├── src/main/java/com/kai/flashcard/
│   │   ├── controller/               SetController (/api/sets), FlashcardImportController (/api/flashcards/parse), ConfigController
│   │   ├── service/                  SetService, ProgressService, ShareService, SetAccessService (quyền), QuestionRules, CardParser
│   │   ├── repository/               Spring Data JPA
│   │   ├── model/                    QuestionSet, Question, QuestionProgress, ProgressRound, ProgressHistory, SetShare
│   │   ├── dto/request, dto/response/   JSON vào / ra
│   │   ├── exception/, config/, util/
│   ├── src/test/                     test đơn vị + test tích hợp (H2 trong bộ nhớ)
│   ├── Dockerfile, docker-compose.yml  build từ mã nguồn (backend; database là PostgreSQL chung)
│   ├── deploy/                       systemd
│   └── README.md                     API, dữ liệu, biến môi trường
└── deploy/                           chạy trên VPS từ bản build sẵn (GitHub Actions)
    ├── docker-compose.vps.yml, deploy-runtime.sh
    └── .env.example
```

## Chạy trên máy

Cần JDK 21, Maven, Node 22. Đăng nhập cần **user-service** (thư mục `user-service` của bộ công cụ) chạy ở `:8002`
(bắt buộc: chưa đăng nhập thì không dùng được).

```bash
# 1. user-service (cửa sổ 1, trong thư mục user-service/backend; đặt ADMIN_EMAIL / ADMIN_PASSWORD lần đầu)
mvn spring-boot:run

# 2. backend (cửa sổ 2): http://localhost:8010, H2 lưu ở ./data
cd backend && mvn spring-boot:run

# 3. giao diện (cửa sổ 3, trong thư mục hub/frontend): mở http://localhost:5170/study-quiz/
npm install && npm run dev
```

Tài khoản mới do ADMIN tạo qua API của user-service (không có đăng ký).

## Kiểm thử

```bash
cd backend && mvn test        # test đơn vị + tích hợp (quyền, chia sẻ, tiến độ, lịch sử)
```

## Deploy

| Cách | Dùng khi | Hướng dẫn |
|---|---|---|
| **GitHub Actions** (khuyên dùng) | Push lên `main` (trừ khi chỉ sửa file `.md`), hoặc bấm *Run workflow* | Workflow [`.github/workflows/study-quiz.yml`](../.github/workflows/study-quiz.yml) ở gốc repo `tool` (chạy khi `study-quiz/` thay đổi): test + build trên GitHub, chép lên VPS, chạy `deploy/docker-compose.vps.yml`, lỗi thì tự quay về bản trước. Chuẩn bị VPS một lần: [backend/README.md](backend/README.md#tự-deploy-bằng-github-actions-oracle-vps) |
| Docker compose từ mã nguồn | Deploy tay, đưa thư mục này lên VPS | `cd backend && docker compose up -d --build` |
| Không Docker | VPS không có Docker | Backend bằng systemd (`backend/deploy/study-quiz.service`) |

Không chạy cùng lúc hai cách Docker trên một VPS (trùng tên container và cổng).

Cổng trên VPS (chỉ mở trên 127.0.0.1, gateway gọi vào):

| Dịch vụ | Cổng |
|---|---|
| Thẻ ôn tập — backend (API) | 8010 |
| user-service | 8002 |
| answer-sheet (pdf-add-blank-space) | 8020 |
| chuyển file (file-transfer) | 8030 |
