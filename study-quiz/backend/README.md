# Thẻ Ôn Tập — backend (API)

> Thuộc bộ **Hộp đồ nghề**: [README gốc](../../README.md) · tổng quan study-quiz: [../README.md](../README.md)

Học bộ thẻ "Key - Đáp án" với 5 chế độ: **Thẻ ghi nhớ**, **Trắc nghiệm** (4 đáp án), **Kiểm tra** (trắc nghiệm / đúng-sai / tự luận, có chấm điểm), **Danh sách thẻ** (sửa, thêm, xoá, sao chép) và **Nhập dữ liệu** (dán văn bản / bảng chép từ Word, Excel, hoặc lấy từ Quizlet). Không nhận file tải lên.

- **Backend** (thư mục này): Spring Boot 3.5, Java 21 — tách văn bản người dùng dán vào thành thẻ (công khai); lưu **bộ câu hỏi + tiến độ** của người đã đăng nhập (user-service) vào PostgreSQL.
- **Giao diện**: React 19 + Vite trong frontend chung của bộ công cụ (`hub/frontend/src/study-quiz/`), không nằm ở thư mục này.
  - Bắt buộc đăng nhập: chưa đăng nhập thì giao diện chỉ hiện yêu cầu đăng nhập (không còn chế độ khách / bộ mẫu).
  - Đăng nhập (thanh trên, user-service): bộ, tiến độ, lịch sử, chia sẻ qua `/api/sets`. Sửa bộ tự lưu sau ~1 giây
    ngừng gõ (kèm `version`, 409 thì tải lại bản mới nhất); tiến độ vào hàng đợi localStorage rồi gửi gộp mỗi 30 giây,
    đủ 50 câu hoặc khi rời tab. Lần đầu đăng nhập có nút đưa các bộ đang lưu trên máy lên tài khoản.
  - Câu trắc nghiệm tự soạn (`CHOICE`, chọn 1 / nhiều đáp án), tab Lịch sử, chia sẻ VIEW/EDIT (thu hồi / rời bộ có hộp xác nhận).
- Repo này chỉ là API (file jar `study-quiz.jar`), cổng **8010**; gateway chuyển `/study-quiz/api/**` vào đây.

```
D:\Kai\tool\study-quiz\
├── backend\                             ← thư mục này (BE)
│   ├── pom.xml                          # chỉ backend (API)
│   ├── src/main/java/com/kai/flashcard/
│   │   ├── controller/                  # C: SetController (/api/sets), FlashcardImportController (/api/flashcards/parse),
│   │   │                                #    ConfigController (/api/config) — nhận request, gọi service, trả DTO
│   │   ├── service/                     # nghiệp vụ: SetService, ProgressService (tạo/sửa/xoá bộ, ghi tiến độ gộp),
│   │   │                                #    QuestionRules (kiểm tra + chấm đáp án), CardParser (tách văn bản dán vào)
│   │   ├── repository/                  # Spring Data JPA: QuestionSet/Question/QuestionProgressRepository, CorrectCount
│   │   ├── model/                       # M: entity QuestionSet, Question, QuestionProgress + QuestionType, QuestionContent
│   │   ├── dto/request, dto/response/   # V: JSON vào / ra (*Request, *Response); không trả entity ra ngoài
│   │   ├── exception/                   # ApiException + ApiExceptionHandler (lỗi JSON {"message"})
│   │   ├── config/                      # SecurityConfig (/api/sets/** cần token user-service), AppProperties
│   │   └── util/UuidV8.java             # sinh id UUIDv8 theo thời gian
│   ├── Dockerfile, docker-compose.yml   # build context = thư mục study-quiz
│   └── deploy/                          # systemd
└── deploy\                              # chạy trên VPS từ bản build sẵn (GitHub Actions)
```

Chiều phụ thuộc: `controller → service → repository → model`; `dto` chỉ phụ thuộc `model`.
Controller không gọi repository trực tiếp, entity không ra khỏi tầng service (luôn đổi sang `*Response`).

## API

| Endpoint | Đầu vào | Ghi chú |
|---|---|---|
| `POST /api/flashcards/parse` | JSON `{"text": "...", "sep": "auto"}` (tối đa 2 triệu ký tự) | `sep`: `auto` · `dash` · `tab` · `colon` · `equals` · `semicolon`. Tự nhận diện văn bản trang Quizlet ("Terms in this set (N)") |

Trả về `{"name", "cards": [{"k", "a"}], "skipped": [...], "warn", "source": "lines" | "quizlet"}`. Lỗi trả JSON `{"message": "..."}`.
Bảng 2 cột chép từ Word / Excel dán vào thành các dòng cách nhau bằng Tab: dòng tiêu đề và cột STT tự bỏ qua.
API này **không lưu gì**: chỉ tách thẻ để người dùng xem trước, rồi FE gọi `POST /api/sets` khi bấm "Tạo bộ".

## Bộ câu hỏi + tiến độ (cần đăng nhập)

Gửi `Authorization: Bearer <accessToken của user-service>`. Mỗi người chỉ thấy bộ của mình và bộ được chia sẻ cho mình
(bộ khác trả 404, không lộ bộ có tồn tại). Tiến độ và lịch sử luôn là của riêng người gọi.
`GET /api/config` (công khai) trả `{"authUrl"}` để FE biết đăng nhập ở đâu.

| Endpoint | Ghi chú |
|---|---|
| `GET /api/sets` | Bộ của mình + bộ được chia sẻ: `id, name, role, ownerEmail, questionCount, correctCount, answeredCount, version, createdAt, updatedAt` (`answeredCount`: số câu đã trả lời, đúng hay sai) |
| `POST /api/sets` | `{name, kind, questions: [...]}` → 201, cả bộ. `kind`: `FLASHCARD` (mặc định) \| `QUIZ`, cố định sau khi tạo, trả về trong danh sách và chi tiết bộ (bộ tạo trước khi có cột này: `FLASHCARD`). `kind` chỉ quyết định bộ hiện ở tab nào trên app, không giới hạn loại câu |
| `GET /api/sets/{id}` | Cả bộ: `questions` (kèm đáp án đúng) + `progress` của người đang đăng nhập, theo id câu hỏi |
| `PUT /api/sets/{id}` | Ghi đè cả bộ: `{name, version, questions}`. Sai `version` → 409 (bộ vừa bị sửa ở tab/máy khác) |
| `PATCH /api/sets/{id}` | Chỉ lưu phần đã đổi (FE dùng khi bấm Lưu, bộ lớn gửi cả bộ qua Cloudflare rất chậm): `{name, version, changed: [{ref?, position, question}], deleted: [id], order?}`. `question.id` có = sửa câu đó, trống = câu mới (`ref` là khoá tạm của FE). `order` (id cũ / ref mới, đủ mọi câu) chỉ gửi khi đổi chỗ; không có thì các câu cũ giữ thứ tự, câu mới chèn ở `position`. Trả `{version, updatedAt, questionCount, created: [{ref, id}]}`, không trả lại cả bộ. Sai `version` hoặc sửa câu đã bị xoá → 409 |
| `DELETE /api/sets/{id}` | Xoá bộ, câu hỏi và tiến độ |
| `PUT /api/sets/{id}/progress` | Gửi tiến độ gộp (tối đa 500 câu/lần) → 204 |
| `DELETE /api/sets/{id}/progress` | Đặt lại tiến độ: lượt đang học được lưu vào lịch sử rồi bắt đầu lượt mới |
| `GET` / `POST /api/sets/{id}/subsets` `{name, questionIds}` | Bộ con của mình thuộc bộ này / tạo bộ con (ai xem được bộ là tạo được, tối đa 50 bộ con mỗi người mỗi bộ) |
| `GET` / `PUT` / `DELETE /api/subsets/{id}` | Bộ con: câu của bộ cha dưới **id riêng của bộ con** (`sources`: id đó → id câu ở bộ cha), tiến độ, cờ. `PUT` đổi tên / danh sách (câu giữ lại giữ tiến độ và cờ). Chỉ người tạo; người khác 404 |
| `PUT` / `DELETE /api/subsets/{id}/progress`, `GET …/rounds`, `GET …/rounds/{roundId}`, `PUT` / `DELETE …/flags/{itemId}` | Tiến độ, lịch sử, cờ **riêng** của bộ con (cùng bảng với bộ, khoá theo id bộ con và id câu của bộ con) |
| `PUT` / `DELETE /api/sets/{id}/flags/{questionId}` | Gắn / bỏ cờ một câu (của riêng mình, mọi quyền xem được bộ) → 204, gọi lại không lỗi. `GET /api/sets/{id}` trả `flags`: id các câu mình đã gắn cờ. Đặt lại tiến độ **không** xoá cờ; xoá câu, xoá bộ, rời / bị thu hồi bộ thì xoá |
| `GET /api/sets/{id}/rounds` | Lịch sử các lượt đã kết thúc, mới nhất trước |
| `GET /api/sets/{id}/rounds/{roundId}` | Một lượt: tóm tắt + đáp án cuối cùng của từng câu |
| `…/api/sets/{id}/tests/**`, `…/api/subsets/{id}/tests/**` | Bài kiểm tra (tab Kiểm tra), tách khỏi tiến độ học: xem mục **Bài kiểm tra** bên dưới |

**Câu hỏi** (`questions[]`), id bỏ trống = câu mới, có id của câu đang có = sửa câu đó:

```json
{ "type": "FLASHCARD", "prompt": "Budget", "answer": "Ngân sách", "explain": "tuỳ chọn" }

{ "type": "CHOICE", "prompt": "Budget nghĩa là gì?",
  "options": [ {"id": "o1", "text": "Hạn chót"}, {"id": "o2", "text": "Ngân sách"}, {"id": "o3", "text": "Kế hoạch chi tiêu"} ],
  "correct": ["o2", "o3"], "multi": true, "explain": "tuỳ chọn", "theory": "tuỳ chọn" }
```

- `CHOICE`: 2–20 đáp án (`MAX_OPTIONS`), id đáp án do FE đặt (chữ, số, `-`, `_`, ≤ 20 ký tự), không trùng nội dung,
  ít nhất 1 đáp án đúng; nhiều đáp án đúng thì phải bật `multi`. Đúng = chọn đủ mọi đáp án đúng, không chọn thừa.
- `explain` (≤ 2000 ký tự) và `theory` (lý thuyết, ≤ 10000 ký tự): không bắt buộc, mọi loại câu; lưu trong cột JSON `content` nên không cần đổi bảng.
- Sửa bộ: chỉ sửa chữ (câu hỏi, nội dung đáp án, giải thích, lý thuyết) → **giữ** tiến độ; đổi loại câu, thêm/bớt đáp án hoặc
  đổi đáp án đúng → **xoá** tiến độ câu đó; câu bị bỏ khỏi bộ → xoá luôn tiến độ.

**Tiến độ** chỉ giữ lần trả lời gần nhất của mỗi câu (ghi đè, không lưu lịch sử):

```json
PUT /api/sets/{id}/progress
[ { "questionId": "…", "selected": ["o2","o3"], "answeredAt": "2026-11-25T10:00:00Z" },   // CHOICE: máy chủ tự chấm
  { "questionId": "…", "isCorrect": true,          "answeredAt": "2026-11-25T10:00:03Z" } ] // FLASHCARD: Đã thuộc / Chưa thuộc
```

- Cùng một câu: bản có `answeredAt` mới hơn thắng (gửi trễ / nhiều máy không ghi đè bản mới). `answeredAt` bỏ trống
  hoặc lệch quá 1 phút về tương lai thì lấy giờ máy chủ.
- Câu không còn trong bộ (bị xoá lúc đang chờ gửi) thì bỏ qua, không báo lỗi.
- FE nên lưu "chờ gửi" vào localStorage ngay khi chọn, rồi gửi gộp khi rời tab (`visibilitychange` + `fetch keepalive`),
  mỗi ~30 giây hoặc đủ 50 câu.

`GET /api/sets/{id}` trả `progress` dạng `{ "<questionId>": { "selected": [...], "isCorrect": true, "answeredAt": "…" } }`.

**Lịch sử (đặt lại tiến độ không làm mất dữ liệu cũ)**: mỗi lần `DELETE /api/sets/{id}/progress`, tiến độ đang có
được chép thành **một lượt** rồi mới xoá; chưa trả lời câu nào thì không tạo lượt.

```json
GET /api/sets/{id}/rounds
[ { "id": "…", "roundNo": 2, "startedAt": "…", "resetAt": "…", "totalQuestions": 40, "answeredCount": 38, "correctCount": 31 }, … ]

GET /api/sets/{id}/rounds/{roundId}
{ "round": { …như trên… }, "progress": { "<questionId>": { "selected": ["o2"], "isCorrect": true, "answeredAt": "…" } } }
```

- Mỗi người, mỗi bộ giữ tối đa `MAX_ROUNDS_PER_SET` (50) lượt gần nhất; lượt cũ hơn bị xoá.
- Lịch sử giữ nguyên dù câu hỏi bị sửa / xoá sau đó (`progress` của lượt có thể chứa id câu không còn trong bộ).
- Xoá bộ thì xoá luôn lịch sử của bộ.

**Bài kiểm tra** (tab Kiểm tra) **tách hẳn** khỏi tiến độ học: không ghi `question_progress`, không đổi "Đã thuộc".
Bộ con dùng cùng các API dưới `/api/subsets/{id}/tests` (id câu = id câu của bộ con).

| API | Mô tả |
|---|---|
| `POST …/tests` `{settings, questions: [{questionId, type, dir, truth}]}` | Tạo bài (thay bài đang làm dở nếu có) → 201 bài + câu. Trình duyệt tự chọn / xáo câu; `type`: `choice` (câu CHOICE) / `mc` / `tf` / `written` (thẻ Key – Đáp án), `dir`: `k2a` / `a2k`, `truth`: câu Đúng/Sai đưa ra đáp án thật hay không |
| `GET …/tests/current` | Bài đang làm dở (200) hoặc 204; bỏ dở quá 30 ngày thì bị xoá |
| `PATCH …/tests/{t}` `{currentIndex, durationMs, answers: [{position, answer, answeredAt}]}` | Lưu bài đang làm → 204. Đáp án mới hơn (`answeredAt`) thắng; `durationMs` chỉ tăng, tối đa bằng thời gian từ lúc tạo bài. Bài đã nộp / đã xoá → 409 / 404 |
| `POST …/tests/{t}/submit` (cùng body) | Nộp bài, máy chủ chấm: `choice` theo đáp án đúng hiện tại, `mc` chọn đúng thẻ của câu, `tf` khớp `truth`, `written` theo `correct` trình duyệt gửi (chấm gần đúng). Bỏ trống = sai, không tính là đã trả lời |
| `PUT …/tests/{t}/answers/{position}/accept` | "Tính là đúng" cho câu tự luận sau khi nộp |
| `DELETE …/tests/{t}` | Huỷ bài đang làm / xoá bài khỏi lịch sử |
| `GET …/tests`, `GET …/tests/{t}` | Bài đã nộp (mới nhất trước) / một bài với từng câu |

`answer`: `choice` → `["o1", …]`, `mc` → id thẻ đã chọn, `tf` → `true` / `false`, `written` → chữ; `null` = bỏ trống.
Thứ tự đáp án **không** lưu (mở lại bài thì xáo lại), đáp án đã chọn giữ theo id. Mỗi người mỗi bộ giữ tối đa
`MAX_TESTS_PER_SET` (50) bài đã nộp. Xoá bộ / bộ con, rời / bị thu hồi bộ thì xoá bài kiểm tra.

## Chia sẻ bộ cho tài khoản khác

Chủ bộ chia sẻ theo **email** (khớp với claim `email` trong token của người nhận). Khi thêm email mới, backend hỏi
user-service (`GET /api/users/exists`, gửi kèm token của người chia sẻ; địa chỉ lấy từ `AUTH_JWKS_URL` bỏ
`/.well-known/jwks.json`): email chưa có tài khoản → 400, user-service không trả lời → 503. Đổi quyền dòng đã có thì không hỏi lại. Lần đầu người nhận mở bộ, tài khoản
(claim `sub`) được gắn vào dòng chia sẻ: tài khoản tạo lại với cùng email sau đó **không** thừa hưởng quyền.

| Việc | Chủ bộ (`OWNER`) | `EDIT` (`EDITOR`) | `VIEW` (`VIEWER`) |
|---|---|---|---|
| Xem, học, tiến độ + lịch sử **riêng** | ✓ | ✓ | ✓ |
| Sửa câu hỏi, đổi tên bộ (`PUT /api/sets/{id}`) | ✓ | ✓ | 403 |
| Chia sẻ / đổi quyền / thu hồi / xoá bộ | ✓ | 403 | 403 |
| Rời bộ (`DELETE …/shares/me`) | 400 | ✓ | ✓ |

| Endpoint | Ghi chú |
|---|---|
| `POST /api/sets/{id}/shares` `{email, permission: VIEW\|EDIT}` | Chia sẻ; email đã có thì chỉ đổi quyền. Email phải có tài khoản trên user-service. Không chia sẻ cho chính mình; tối đa `MAX_SHARES_PER_SET` (100) người/bộ |
| `GET /api/sets/{id}/shares` | `[{id, email, permission, opened, createdAt, updatedAt}]` — `opened`: người nhận đã mở bộ |
| `PATCH /api/sets/{id}/shares/{shareId}` `{permission}` | Đổi quyền |
| `DELETE /api/sets/{id}/shares/{shareId}` | **Thu hồi: xoá luôn tiến độ + lịch sử của người đó với bộ này** |
| `DELETE /api/sets/{id}/shares/me` | Người nhận tự rời bộ: xoá tiến độ + lịch sử của chính mình |

| API quản trị (chỉ ADMIN, chặn ở service và ở gateway) | Trả về |
|---|---|
| `GET /api/admin/stats` | Chỉ số đếm: `sets, questions, flashcards, choiceQuestions, owners, learners, shares, openedShares, progressEntries, finishedRounds`. **Không** trả tên bộ, nội dung câu hỏi hay email người dùng |
| `GET /api/admin/sets?q=&page=0&size=50` | Mọi bộ của mọi người (lọc theo tên bộ / email chủ bộ, `size` ≤ 100), mới sửa trước: `{items, total, page, size}`, mỗi bộ có tên, loại, chủ bộ, số câu, số lượt chia sẻ, ngày tạo / sửa |
| `GET /api/admin/sets/{id}` | Một bộ kèm câu hỏi và đáp án — **chỉ xem**: không có API quản trị để sửa / xoá bộ của người khác (gọi `PUT`/`DELETE /api/sets/{id}` vẫn 404 như với người lạ), không trả tiến độ của ai |

- Chủ bộ **không** xem được tiến độ của người được chia sẻ; mỗi người chỉ thấy tiến độ của mình.
- Thu hồi / rời bộ không hoàn tác được. FE **phải hỏi xác nhận** trước khi gọi, ví dụ:
  - Thu hồi: *"Thu hồi quyền của viv@…? Toàn bộ tiến độ và lịch sử học của người này với bộ sẽ bị xoá vĩnh viễn."*
  - Rời bộ: *"Rời bộ này? Toàn bộ tiến độ và lịch sử học của bạn với bộ sẽ bị xoá vĩnh viễn."*
- Hai người cùng sửa một bộ: `version` trả 409 cho người lưu sau, không ghi đè.
- Xoá bộ: xoá cả câu hỏi, chia sẻ, tiến độ và lịch sử của mọi người.

## Nhóm bộ (collections)

Nhóm gom nhiều bộ cùng loại (vd. "PRM393 – Tất cả đề"). Chỉ là liên kết: **một bộ nằm được trong nhiều nhóm**, xoá nhóm
hay bỏ bộ khỏi nhóm không xoá bộ; xoá bộ thì bộ tự rời mọi nhóm. Chỉ chủ nhóm đổi tên, chọn bộ, chia sẻ, xoá nhóm.

| Endpoint | Ghi chú |
|---|---|
| `GET /api/collections` | Nhóm của mình + nhóm được chia sẻ: `id, name, kind, role, ownerEmail, setIds (theo thứ tự), createdAt, updatedAt` |
| `POST /api/collections` `{name, kind}` | Tạo nhóm (`kind`: flashcard \| quiz) |
| `PATCH /api/collections/{id}` `{name}` | Đổi tên |
| `DELETE /api/collections/{id}` | Xoá nhóm (giữ các bộ) |
| `PUT /api/collections/{id}/sets` `{setIds: [...]}` | Thay cả danh sách bộ theo thứ tự (bỏ trùng, tối đa 500). Mỗi bộ phải mở được và cùng loại với nhóm |
| `GET/POST /api/collections/{id}/shares`, `PATCH/DELETE …/shares/{shareId}` | Chia sẻ nhóm theo email, giống chia sẻ bộ |
| `DELETE /api/collections/{id}/shares/me` | Người nhận rời nhóm |

**Quyền với một bộ** = mức cao nhất trong: là chủ bộ; được chia sẻ trực tiếp; được chia sẻ một nhóm chứa bộ đó **với
điều kiện chủ nhóm cũng là chủ bộ**. Nghĩa là chia sẻ nhóm chỉ chuyển tiếp các bộ của chính chủ nhóm; bộ người khác
chia sẻ cho chủ nhóm vẫn nằm trong `setIds` nhưng người nhận không mở được (404), giao diện hiện là "Bộ không mở được".
Bộ thêm vào nhóm sau sẽ tự mở được cho người nhận; bộ bị bỏ khỏi nhóm thì mất quyền (trừ khi được chia sẻ trực tiếp).
Bộ chỉ có quyền qua nhóm thì không "rời bộ" được (400): rời nhóm. Thu hồi / rời nhóm **giữ** tiến độ của người nhận.

Học cả nhóm không cần API riêng: giao diện tải từng bộ (`GET /api/sets/{id}`), trộn câu, và gửi tiến độ về từng bộ gốc.

**Bảng** (Hibernate tự tạo / thêm cột khi khởi động, `ddl-auto=update`): `question_sets`, `questions`
(cột `content` kiểu JSON/jsonb giữ phần riêng theo loại), `question_progress` (lượt đang học, khoá chính
`user_id + question_id`), `progress_rounds` (mỗi lượt đã kết thúc 1 dòng), `progress_history`
(đáp án cuối của từng câu trong lượt, khoá chính `round_id + question_id`), `test_attempts` (mỗi bài kiểm tra 1 dòng: `status` `IN_PROGRESS` / `SUBMITTED`, `settings` JSON, số câu, đã trả lời, đúng, `current_index`, `duration_ms`, thời điểm tạo / lưu / nộp), `test_answers` (từng câu của bài theo thứ tự, khoá chính `attempt_id + position`: `question_id`, `type`, `dir`, `truth`, `answer` JSON, `is_correct`, `answered_at`), `set_shares` (chia sẻ: `set_id + grantee_email`
duy nhất, `grantee_user_id` gắn ở lần mở đầu), `collections`, `collection_sets` (`collection_id + set_id` duy nhất,
`position`), `collection_shares` (giống `set_shares`). `question_flags` (cờ của từng người, khoá chính `user_id + question_id`), `subsets` (bộ con: `parent_id`, `owner_id`, tên), `subset_items` (câu của bộ con: id riêng, `question_id` của bộ cha, `position`). `question_sets.owner_email`: email chủ bộ lúc tạo (bộ tạo trước khi có cột này: null).
`ddl-auto=update` **không** xoá / đổi tên cột, đổi kiểu hay chuyển dữ liệu — những việc đó phải chạy SQL tay.

## Lấy dữ liệu từ Quizlet trên VPS

Máy chủ **không tự tải trang Quizlet**. Quizlet không mở API công khai cho bên ngoài, trang bộ thẻ có lớp chống bot ("Press & Hold") nên yêu cầu gửi từ IP máy chủ thường bị chặn, và điều khoản của Quizlet không cho phép thu thập tự động. Vì vậy app lấy dữ liệu **bằng chính trình duyệt của người dùng**:

1. Vào tab **Nhập dữ liệu**, kéo nút **"Lấy thẻ Quizlet"** lên thanh dấu trang (làm một lần).
2. Mở bộ thẻ trên quizlet.com, đợi danh sách "Terms in this set" hiện đủ.
3. Bấm dấu trang. Dấu trang đọc từng thẻ ngay trên trang Quizlet (2 khối chữ `.TermText` của mỗi thẻ, nên thuật ngữ nhiều dòng như "câu hỏi + A. B. C. D." vẫn là một thẻ), rồi gửi danh sách qua `postMessage` (app chỉ chấp nhận từ `*.quizlet.com`) và app hiện danh sách để kiểm tra trước khi lưu.
   - Dấu trang gửi về tab tên `tb-study-quiz` nếu trình duyệt cho phép nhắm tới tab đó (thường chỉ khi chính tab đó đã mở trang Quizlet), tab này vẫn giữ đăng nhập.
   - Thường thì app mở tab mới. Tab mới chưa đăng nhập (đăng nhập lưu theo từng tab) thì chuyển danh sách sang một tab Thẻ ôn tập khác đang đăng nhập (`BroadcastChannel`); không có tab nào thì giữ lại đến khi đăng nhập.
   - Dấu trang bản cũ chỉ gửi chữ của cả trang, máy chủ tách bằng `/api/flashcards/parse` (sai với thẻ nhiều dòng): app nhắc kéo lại dấu trang.

Nếu tab không tự hiện thẻ, dấu trang đã chép sẵn danh sách vào bộ nhớ tạm (mỗi thẻ một dòng, Tab ngăn cách): dán vào ô "Dán nội dung". Bộ thẻ riêng tư cần đăng nhập Quizlet trước. Trên điện thoại khó dùng dấu trang: chọn toàn bộ trang Quizlet, sao chép rồi dán.

## Chạy trên máy (dev)

```bash
cd D:\Kai\tool\study-quiz\backend
mvn spring-boot:run                                   # API :8010
# giao diện: trong hub/frontend chạy npm run dev, mở http://localhost:5170/study-quiz/
# (proxy /study-quiz/api sang :8010, /user-service sang :8002)
```

Service luôn dùng PostgreSQL (database + role `flashcard`), chỉ đổi được host / port: chạy trên máy thì đặt
`DB_HOST=localhost` và `DB_PASSWORD`, với một PostgreSQL có database `flashcard` (vd. nối PostgreSQL trên VPS qua
`ssh -N -L 5432:127.0.0.1:5432 ubuntu@<IP-VPS>`). Phần `/api/sets` cần user-service chạy ở `:8002`
(thư mục `user-service` của bộ công cụ) để lấy khoá kiểm tra token.

Build: `mvn clean package` → `target/study-quiz.jar` (chỉ API).
Test backend: `mvn test`.

## Deploy lên VPS

Đưa thư mục `study-quiz` lên VPS, ví dụ ở `/opt/study-quiz`.

```bash
docker network create toolbox              # 1 lần: mạng chung với user-service (bỏ qua nếu đã tạo)
# user-service phải đang chạy trong mạng Docker dùng chung
cd /opt/study-quiz/backend
cp .env.example .env && nano .env         # đặt DB_PASSWORD
docker compose up -d --build              # API 127.0.0.1:8010 (database: PostgreSQL chung)
curl http://127.0.0.1:8010/api/config     # {"authUrl":"/user-service"}
```

Trình duyệt không gọi thẳng cổng 8010: nginx → gateway (`gateway/deploy/nginx-host.conf`) → API.

### Tự deploy bằng GitHub Actions (Oracle VPS)

Workflow `.github/workflows/study-quiz.yml` (ở gốc repo `tool`) chạy khi push lên `main` có thay đổi trong `study-quiz/`, trừ file `.md`
(hoặc bấm tay *Run workflow* trong tab Actions):

1. Chạy test + build backend (`study-quiz.jar`) trên GitHub.
2. Đóng gói kèm `deploy/docker-compose.vps.yml` + `deploy/deploy-runtime.sh`, chép lên VPS (`scp`).
3. Trên VPS (`ssh`): giải nén vào `/home/ubuntu/app/study-quiz/current/` (bản đang chạy chuyển sang `previous/`),
   chạy `docker compose` — **không build image trên VPS** (chỉ kéo `eclipse-temurin:21-jre`, chạy được cả ARM). Database là PostgreSQL chung (thư mục `postgres`, cài một lần theo `postgres/README.md`), phải có trước.
4. Kiểm tra `127.0.0.1:8010/api/config` trả 200 trong 120 giây; không được thì **tự quay về bản
   trước**, workflow báo lỗi (bản lỗi giữ ở `failed/` để xem). Container giao diện cũ (`study-quiz-web`, cổng 8082)
   của các bản trước tự bị xoá.

**Mọi biến môi trường nạp từ GitHub** (repo `tool` → Settings → Secrets and variables → Actions, đặt chung cho cả repo), không cần file `.env`
trên VPS. Workflow gói các biến thành base64 (ẩn trong log), gửi qua SSH, chỉ giải ra trong phiên deploy (không ghi xuống
đĩa VPS) rồi `docker compose` đọc thẳng từ môi trường. Thiếu secret bắt buộc thì workflow dừng ngay từ bước đầu.

| Loại | Tên | Bắt buộc | Mặc định / ghi chú |
|---|---|---|---|
| Secret | `ORACLE_HOST` | ✓ | Địa chỉ VPS |
| Secret | `ORACLE_SSH_KEY` | ✓ | Toàn bộ nội dung khoá SSH riêng (kể cả dòng BEGIN / END) |
| Secret | `STUDY_QUIZ_DB_PASSWORD` | ✓ | Mật khẩu role `flashcard` trong PostgreSQL chung (tạo lúc cài; trong container vẫn là `DB_PASSWORD`) (đổi mật khẩu: `ALTER ROLE` trước, xem `postgres/README.md`) |
| Secret | `ORACLE_USER` | | `ubuntu` |
| Secret | `ORACLE_PORT` | | `22` |
| Variable | `STUDY_QUIZ_APP_DIR` | | `/home/ubuntu/app/study-quiz` (đổi nếu user khác `ubuntu`) |
| Variable | `AUTH_JWKS_URL` | | `http://user-service:8080/.well-known/jwks.json` (container user-service cùng mạng Docker dùng chung) |
| Variable | `AUTH_ISSUER` | | `user-service` (phải trùng `JWT_ISSUER` của user-service) |
| Variable | `AUTH_PUBLIC_URL` | | `/user-service` (trình duyệt gọi để đăng nhập) |
| Variable | `MAX_SETS_PER_USER`, `MAX_QUESTIONS_PER_SET`, `MAX_OPTIONS`, `MAX_PROGRESS_BATCH`, `MAX_ROUNDS_PER_SET`, `MAX_TESTS_PER_SET`, `MAX_SHARES_PER_SET` | | 500, 2000, 20, 500, 50, 50, 100 |
| Variable | `STUDY_QUIZ_JAVA_OPTS` | | `-XX:MaxRAMPercentage=75 -Djava.io.tmpdir=/tmp` |
| Variable | `DB_HOST`, `DB_PORT` | | `postgres`, `5432` (dùng chung với user-service) |

Variable bỏ trống thì không gửi, ứng dụng dùng mặc định. Đổi secret / variable xong bấm *Run workflow* để áp dụng.

**Chuẩn bị VPS một lần:**

```bash
# Docker + plugin compose; user deploy dùng được docker (nhóm docker, hoặc sudo không hỏi mật khẩu)
sudo usermod -aG docker ubuntu            # đăng nhập lại để có hiệu lực
# nginx công khai: 1 lần, theo gateway/deploy/nginx-host.conf
```

Thư mục `STUDY_QUIZ_APP_DIR` và mạng Docker dùng chung (`SHARED_NETWORK`, mặc định lấy theo container `postgres`, VPS mới là `toolbox`) workflow tự tạo nếu chưa có.

- Cổng `127.0.0.1:8010` trên VPS phải còn trống.
- Đăng nhập cần user-service: mặc định gọi container `user-service` cùng mạng Docker dùng chung; user-service ở chỗ khác thì đặt
  Variable `AUTH_JWKS_URL`.
- Workflow không đụng nginx. Dữ liệu nằm ở PostgreSQL chung (database `flashcard`, volume `postgres_pgdata`), xem / sao lưu: `postgres/README.md`.
- Chạy lại bản đang có: bấm *Run workflow* (nạp lại biến từ GitHub). Chạy tay trên VPS thì phải tự đặt biến, vd.
  `DB_PASSWORD=… bash /home/ubuntu/app/study-quiz/current/deploy-runtime.sh` (hoặc để trong `APP_DIR/.env`, tuỳ chọn;
  biến từ môi trường ưu tiên hơn file).
- Đừng chạy song song `backend/docker-compose.yml` (build từ mã nguồn) trên cùng VPS: trùng tên
  container và cổng.

Không dùng Docker: backend chạy bằng systemd (xem đầu file `deploy/study-quiz.service`, cổng 8010).

| Biến môi trường | Mặc định | Ghi chú |
|---|---|---|
| `PORT` | 8010 | Cổng HTTP của backend (trong Docker là 8080, ánh xạ ra 8010) |
| `DB_HOST`, `DB_PORT` | postgres, 5432 | PostgreSQL chung; database và user cố định là `flashcard`. Chỉ điền IP / tên máy, không điền chuỗi JDBC |
| `DB_PASSWORD` | *(trống)* | Mật khẩu role `flashcard` (bắt buộc) |
| `DDL_AUTO` | update | Hibernate tự tạo bảng / thêm cột |
| `AUTH_JWKS_URL` | `http://localhost:8002/.well-known/jwks.json` | Khoá kiểm tra token của user-service |
| `AUTH_ISSUER` | user-service | Phải trùng `JWT_ISSUER` của user-service |
| `AUTH_PUBLIC_URL` | /user-service | Trình duyệt gọi để đăng nhập |
| `MAX_SETS_PER_USER` | 500 | |
| `MAX_QUESTIONS_PER_SET` | 2000 | |
| `MAX_OPTIONS` | 20 | Số đáp án tối đa mỗi câu `CHOICE` |
| `MAX_PROGRESS_BATCH` | 500 | Số câu tối đa mỗi lần gửi tiến độ |
| `MAX_ROUNDS_PER_SET` | 50 | Số lượt lịch sử giữ lại mỗi người mỗi bộ |
| `MAX_TESTS_PER_SET` | 50 | Số bài kiểm tra đã nộp giữ lại mỗi người mỗi bộ |
| `MAX_SHARES_PER_SET` | 100 | Số tài khoản được chia sẻ tối đa mỗi bộ |
