---
name: dokkai-lesson
description: Tạo hoặc sửa một bài Đọc hiểu Tiếng Nhật (Minna no Nihongo II, 初級で読めるトピック25, bài 26–50) cho phần "Đọc hiểu" của trang /japanese/ trong hub — đọc PDF scan "Đọc hiểu.pdf" để chép bài đọc có furigana (OCR bằng mắt), cắt hình minh họa / bảng / biểu đồ, chép câu hỏi và đáp án vào lesson.json, gạch chân từ + nghĩa tiếng Việt để bấm xem và lưu flashcard, rồi đẩy lên R2 và nạp đáp án vào database. Dùng khi người dùng nhờ "làm bài đọc 27", "thêm bài đọc hiểu", sửa bài đọc / đáp án / ảnh của một bài dokkai.
---

# Tạo bài Đọc hiểu (Dokkai) cho /japanese/

Mọi thứ nằm trong `hub/frontend/`:

| Đường dẫn | Là gì |
|---|---|
| `tools/dokkai/prepare.py` | Script chuẩn bị dữ liệu: cắt ảnh, tách từ, đẩy R2, ghi SQL. **Docstring đầu file là nguồn chính xác nhất**. Dùng lại hàm của `tools/choukai/prepare.py` (tách từ, SQL, upload). |
| `tools/choukai/vocab-vi.json` | Nghĩa tiếng Việt của từ, **dùng chung** với Nghe hiểu. `"dk27:từ"` = nghĩa riêng cho bài đọc 27. |
| `tools/dokkai/vocab-todo.json` | Từ chưa có nghĩa của bài đọc (bước `words` ghi ra) |
| `japanese/data/dokkai/<bài>/` | `lesson.json`, ảnh `r<bài đọc>-<n>.jpg` |
| `src/japanese/Dokkai.jsx` | Trang Đọc hiểu (hash `#doc-<bài>-<bài đọc>`); câu hỏi / chấm bài dùng chung `exercise.jsx` với Nghe hiểu |

`japanese/data/` bị `.gitignore` và là nội dung có bản quyền: **không commit, không đưa vào build**. Bản chạy thật đọc từ R2 (`library/japanese/dokkai/`), đáp án nằm trong database (bảng `jp_key`, course `dokkai`), server chấm bài.

## Sách

`Đọc hiểu.pdf` trong thư mục sách (hỏi người dùng nếu chưa biết; đã dùng: `C:/Users/ptvvu/OneDrive/Máy tính/N4`). Bản scan 124 trang, **không có lớp chữ**: phải đọc ảnh. Mỗi bài có **本文** (bài đọc chính + câu hỏi) và thường có **プラスアルファ** (bài đọc thêm). Trang PDF đếm từ 0 (như pymupdf); số trang in trên sách = trang PDF + 3.

Trang PDF của từng phần (đã kiểm tra bằng mắt khi làm 26–50; "+" = trang có khung trích / bài đọc phụ):

| Bài | 本文 | プラスアルファ | | Bài | 本文 | プラスアルファ |
|---|---|---|---|---|---|---|
| 26 | 1–2 | 3–4 | | 39 | 43–45 | 46 |
| 27 | 5–6 | — | | 40 | 47–48 | 49 + 50 (2 bài đọc) |
| 28 | 7–8 | — | | 41 | 51–52 | — |
| 29 | 9–10 | — | | 42 | 53–54 | 55–56 |
| 30 | 11–12 | 13–14 | | 43 | 57–60 (60: khung) | — |
| 31 | 15–16 | 17–18 | | 44 | 61–63 (63: khung) | 64 |
| 32 | 19–20 | 21–22 | | 45 | 65–66 | 67–68 |
| 33 | 23–24 | 25–26 | | 46 | 69–70 | 71–72 |
| 34 | 27–28 | — | | 47 | 73–74 | 75–76 |
| 35 | 29–31 (31: khung) | 32 | | 48 | 77–80 | — |
| 36 | 33–34 | — | | 49 | 81–83 | 84 |
| 37 | 35–38 | — | | 50 | 85–87 | 88 |
| 38 | 39–40 | 41 + 42 (2 bài đọc) | | | | |

Sau đó: ことばの翻訳 (từ vựng Anh/Thái/Indo… theo bài, trang ~93–118, tham khảo nghĩa được), **解答 (đáp án) trang 119–123** (119: 26–31, 120: 31プラス–34, 121: 35–40, 122: 41–46, 123: 46プラス–50). Câu hỏi mở (あなたの国では…?, どう思いますか) không có đáp án.

Đọc trang: render bằng pymupdf rộng 1500 px (`z = 1500 / page.rect.width`), cắt đôi trên/dưới để chữ và furigana đủ to; zoom vùng chữ nhỏ bằng `clip=`. Xem nhanh cả sách: ghép ảnh thu nhỏ nhiều trang vào một tấm.

## Quy trình một bài mới

1. **Render và đọc** các trang của 本文, プラスアルファ và dòng đáp án của bài trên trang 119–122.
2. **"OCR"**: chép chữ trong ảnh vào `japanese/data/dokkai/<bài>/lesson.json` (định dạng bên dưới). Chép đúng chữ trong sách; ngắt đoạn theo ý (một lượt nói / một đoạn văn), không theo dòng in. Furigana viết `{漢字|かな}` cho **mọi** chữ Hán (cả chỗ sách không in furigana: dùng cách đọc đúng trong ngữ cảnh), trong bài đọc, tiêu đề, câu hỏi, lựa chọn. Số viết chữ số thường (`400キロ`, `1～7センチ`).
3. **Cắt ảnh**: tranh, ảnh chụp, biểu đồ, bảng phức tạp → ảnh. Chữ thường (kể cả chữ trong khung, thư, menu đơn giản) → chép thành chữ để bấm được từ. Thêm vào `tools/dokkai/crops.json`: `{"<bài>": {"r1-1.jpg": [trang, x0, y0, x1, y1]}}`, tọa độ px trên trang render rộng **1500 px**. Tên ảnh `r<số bài đọc>-<thứ tự>.jpg`. Tranh đi kèm câu hỏi (mặt a〜e, tranh xếp thứ tự, sơ đồ điền ô) đặt ở `"image"` của section thay vì trong bài đọc.
4. **Chạy** (ở `hub/frontend`):
   ```
   python -I tools/dokkai/prepare.py <bài> --book "<thư mục sách>"      # images + words
   ```
   Mở từng ảnh vừa cắt để chắc không mất nét / không dính chữ. Sửa `crops.json` rồi `--steps images --force` (không có `--force` thì ảnh đã có bị bỏ qua).
5. **Nghĩa từ**: bước `words` ghi từ chưa có nghĩa vào `tools/dokkai/vocab-todo.json`. Thêm nghĩa tiếng Việt ngắn gọn vào `tools/choukai/vocab-vi.json` (kiểm tra từ đã có chưa; nghĩa riêng cho bài đọc: `"dk<bài>:từ"`; `"-"` = không gạch chân: tên riêng, tên tổ chức viết tắt). Chạy lại `--steps words` tới khi todo rỗng.
6. **Xem trên trang**: `npm run dev` (launch config `hub`), mở `http://localhost:5170/japanese/#doc-<bài>-1`. Kiểm tra: chữ khớp sách, ảnh đúng chỗ, bấm từ ra nghĩa, "Chọn từ" tô được từ, danh sách "Từ vựng trong bài", làm thử từng phần câu hỏi rồi Kiểm tra: điểm khớp đáp án sách.
7. **Đẩy lên**: `python -I tools/dokkai/prepare.py <bài> --steps upload` (cần `R2_*` từ biến môi trường hoặc `file-transfer/backend/.env`; khóa do người dùng cung cấp, Claude không tự nhập). `lesson.json` lên R2 tự bỏ đáp án. Bước này cũng ghi `japanese/data/dokkai.sql`; người dùng chạy trên VPS:
   `docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < dokkai.sql`
   Chưa nạp SQL thì trang thật báo "Bài này chưa có đáp án trên máy chủ".

## Định dạng lesson.json

```jsonc
{
  "id": "26", "title": "第26課",
  "pages": { "本文": [1, 2], "プラスアルファ": [3, 4], "answers": 119 },   // trang PDF, để tra lại
  "readings": [{
    "no": 1, "kind": "本文",                                          // hoặc "プラスアルファ"
    "title": "{宇宙|うちゅう}ステーションの{生活|せいかつ}はどうですか",
    "passage": [
      { "sp": "――", "t": "{宇宙|うちゅう}ステーションはどこにあるんですか。" },   // lượt hỏi (phỏng vấn): sp = dấu trong sách
      { "t": "{地球|ちきゅう}から400キロ{上|うえ}を{飛|と}んでいます。" },          // một đoạn
      { "img": "r1-1.jpg", "side": true },        // ảnh; side = nằm cạnh chữ (màn hình rộng), bỏ = ảnh to giữa bài
      { "t": "（{参考|さんこう}：…）", "src": true },  // nguồn, chữ nhỏ canh phải
      { "t": "〈{元気|げんき}になるズボン〉", "h": true },   // tiêu đề nhỏ trong bài
      { "t": "{材料|ざいりょう}…\n…", "box": true, "label": "1)" }   // chữ trong khung (thư, memo, thơ); \n = xuống dòng
    ]
  }],
  "sections": [{                     // mỗi nhóm câu hỏi (Ⅰ, Ⅱ, クイズ…) là một section, chấm và lưu riêng
    "no": 1, "reading": 1,           // reading = bài đọc mà nhóm câu hỏi này thuộc về
    "image": "r1-2.jpg",             // (không bắt buộc) tranh của câu hỏi, hiện dưới đề
    "question": "Ⅰ　{正|ただ}しいものに○、{正|ただ}しくないものに×を{書|か}いてください。",
    "fields": [{ "label": "○ / ×", "options": ["○", "×"] }],
    "items": [{ "part": "1)", "prompt": "…", "answer": ["×"] }]
  }, {
    "no": 2, "reading": 1, "question": "Ⅱ　{考|かんが}えて{答|こた}えてください。", "open": true,   // câu hỏi mở: không chấm
    "fields": [{ "type": "text" }],
    "items": [{ "part": "1.", "prompt": "どうして…と{思|おも}いますか。", "answer": [null] }]
  }, {
    "no": 3, "reading": 2, "question": "クイズ：…",
    "fields": [{ "options": ["①", "②", "③"] }],
    "items": [{ "part": "1.", "prompt": "…", "choices": ["①6か{月|げつ}", "②{6日|むいか}", "③6{時間|じかん}"], "answer": ["③"] }]
  }]
}
```

- `sections[].no` đánh số liên tục trong cả bài (1, 2, 3…), không đánh lại theo bài đọc: đó là khóa lưu tiến độ và đáp án.
- `fields`, `items`, `answer`, `example`, `choices` giống hệt Nghe hiểu (xem skill choukai-lesson và `src/japanese/answers.js`): field chọn (`options`), field viết (`"type": "text"`, đáp án ngăn bằng `／`, hoặc `{ "any": [từ khóa], "show": "đáp án in trong sách" }`), `null` = không chấm.
- `choices` bắt đầu bằng nhãn của option (`①…`, `a. …`) thì nút chọn hiện cả nội dung lựa chọn.
- Câu điền vào chỗ trống trong bảng / sơ đồ (①〜⑤に…書いてください): mỗi ô một item `"part": "①"`, field `text`; đặt ảnh sơ đồ vào bài đọc.
- Câu xếp thứ tự (a〜f を話の順に並べて): mỗi vị trí một item, field chọn với options `["a","b",…]`.
- Câu nối (1)〜5) với a〜e, lựa chọn dùng chung): field `{ "options": ["a","b",…], "choices": ["a. …","b. …"] }`; `choices` của field in một lần trên đầu nhóm câu.
- Item có số lựa chọn khác field chung (câu ①② lẫn câu ①②③): đặt `fields` riêng trong item, ví dụ `"fields": [{ "options": ["①","②"] }]`.
- Trên server, đáp án được chấm theo giá trị (option so khớp đúng, text theo `／` / `any`); `fields` riêng của item chỉ ảnh hưởng giao diện.
- `w` (mỗi đoạn, mỗi item) và `words` do bước `words` ghi, **không viết tay**.

## Đã làm

Bài 26–50 (lesson.json, ảnh, nghĩa từ trong `japanese/data/dokkai/`). Đẩy R2 + nạp SQL: người dùng tự chạy `--steps upload` cho các bài cần lên.
