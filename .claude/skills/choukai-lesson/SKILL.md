---
name: choukai-lesson
description: Tạo hoặc sửa một bài Nghe hiểu Tiếng Nhật (Minna no Nihongo II, Choukai Tasuku 25, bài 26–50) cho trang /japanese/ của hub — đọc PDF scan của sách để chép script có furigana, bài tập, đáp án vào lesson.json, cắt hình bài tập, chuyển audio, căn thời gian bằng Whisper, tách từ + nghĩa tiếng Việt, rồi đẩy lên R2. Dùng khi người dùng nhờ "làm bài 31", "thêm bài nghe", "tách bài tập tiếng Nhật", sửa đáp án/script của một bài choukai.
---

# Tạo bài Nghe hiểu (Choukai) cho /japanese/

Mọi thứ nằm trong `hub/frontend/`:

| Đường dẫn | Là gì |
|---|---|
| `tools/choukai/prepare.py` | Script chuẩn bị dữ liệu. **Docstring đầu file là nguồn chính xác nhất** về các bước và cờ: đọc lại trước khi chạy. |
| `tools/choukai/vocab-vi.json` | Nghĩa tiếng Việt của từ (bước `words`), dùng chung với Đọc hiểu (skill dokkai-lesson): sửa nghĩa một từ là đổi ở cả hai |
| `japanese/data/choukai/<bài>/` | `lesson.json`, `<track>.mp3`, `exN.jpg`, `<track>.words.json` (kết quả Whisper) |
| `japanese/data/choukai/index.json` | Danh sách bài, `prepare.py` tự viết lại |
| `src/japanese/Choukai.jsx`, `answers.js` | Trang web và cách chấm đáp án |

`japanese/data/` bị `.gitignore` (`**/data/`) và là nội dung có bản quyền của sách: **không commit, không đưa vào build**. Bản chạy thật đọc từ R2 (`library/japanese/choukai/`).

## Nguồn

Hỏi người dùng thư mục sách (`--book`) nếu chưa biết. Thư mục đó có:
- `Nghe hiểu.pdf`: bản scan, trang 479 x 697 pt.
- `File nghe sách nghe hiểu Choukai Tasuku/Minna Choukai 26 - 34|35 - 42|43 - 50/NN *.wma`: CD A, B, C.

Đã làm: cả sách, bài 26–50. Bảng dưới để tra khi cần sửa một bài.

**Số trang đếm từ 1** (trang 1 = trang đầu file PDF) trong `CROPS` và `lesson.pages`; `prepare.py` dùng `doc[page-1]`. Ảnh render bằng pymupdf thì đánh số từ 0, nên trang `pNNN.png` là trang NNN+1.

- **Trang bài tập** của bài *n*: trang `2(n-25)` và `2(n-25)+1`. Ví dụ 31 → 12, 13; 50 → 50, 51.
- **Đáp án**: trang 134 (26–30), 135 (31–37), 136 (38–43), 137–138 (44–50).
- **Script** và **track** (mỗi mục là một track):

| Bài | Script | Track | | Bài | Script | Track |
|---|---|---|---|---|---|---|
| 26 | 55–57 | A-01..04 | | 39 | 95–99 | B-18..21 |
| 27 | 60–63 | A-05..08 | | 40 | 98–101 | B-22..25 |
| 28 | 63–66 | A-09..12 | | 41 | 102–105 | B-26..29 |
| 29 | 66–68 | A-13..17 | | 42 | 105–108 | B-30..32 |
| 30 | 68–72 | A-18..21 | | 43 | 108–111 | C-01..04 |
| 31 | 72–74 | A-22..25 | | 44 | 110–113 | C-05..10 |
| 32 | 74–77 | A-26..29 | | 45 | 113–117 | C-11..14 |
| 33 | 77–80 | A-30..33 | | 46 | 117–120 | C-15..18 |
| 34 | 80–82 | A-34..37 | | 47 | 120–123 | C-19..22 |
| 35 | 82–86 | B-01..04 | | 48 | 122–126 | C-23..26 |
| 36 | 86–88 | B-05..08 | | 49 | 126–129 | C-27..31 |
| 37 | 88–91 | B-09..12 | | 50 | 129–132 | C-32..35 |
| 38 | 92–95 | B-13..17 | | | | |

**Track thiếu**: bộ file nghe không có A-24 (bài 31 mục 3) và A-36 (bài 34 mục 3). Mục đó đặt `"noAudio": true`: `prepare.py` bỏ qua bước audio/align, trang web chỉ hiện script và ghi chú thiếu file. Nếu sau này có file thì bỏ cờ này rồi chạy lại.

Trên Windows, chạy Python với `-X utf8` (hoặc `sys.stdout.reconfigure(encoding='utf-8')`) để in được chữ Nhật; `-I` bỏ qua `PYTHONIOENCODING`.

Mục có nhiều đoạn không ghi số (một bài nói liền) thì để `part` của script là `""` và đặt `"listen": ""` cho các item. Item cùng `part` có thể lặp lại (ví dụ nhiều câu ○/× thuộc đoạn `1)`).

Đọc trang PDF: render ra PNG vào thư mục scratchpad bằng pymupdf (`page.get_pixmap(dpi=150)`) rồi xem ảnh. Zoom vùng chữ nhỏ (furigana, số câu) bằng dpi cao hơn hoặc `clip=`.

## Quy trình một bài mới

1. **Render và đọc** trang bài tập, trang script, trang đáp án của bài.
2. **Viết `japanese/data/choukai/<bài>/lesson.json`** theo định dạng bên dưới. Chép đúng chữ trong sách. Furigana viết dạng `{漢字|かな}` cho **mọi** chữ Hán, cả trong `question`, `label`, `choices`, `answer`, `script`, `vocab`.
3. **Cắt hình**: thêm mục cho bài vào `CROPS` trong `prepare.py`: `'exN.jpg': (trang, x0, y0, x1, y1)`, đơn vị point. Tìm tọa độ trên ảnh đã render (tọa độ px × 72 / dpi). Mỗi mục có hình thì đặt `"image": "exN.jpg"` trong section.
4. **Chạy** (ở `hub/frontend`):
   ```
   python -I tools/choukai/prepare.py <bài> --book "<thư mục sách>"          # audio, images, align
   python -I tools/choukai/prepare.py <bài> --steps words
   ```
   Sau khi chạy, mở `exN.jpg` để kiểm tra hình cắt có đủ không. Nếu thiếu thì sửa `CROPS` rồi chạy lại `--steps images --force`.
5. **Nghĩa từ**: bước `words` ghi những từ chưa có nghĩa vào `tools/choukai/vocab-todo.json`. Thêm nghĩa tiếng Việt ngắn gọn cho các từ đó vào `vocab-vi.json`. Dùng `"26:từ"` nếu một bài cần nghĩa riêng, dùng `"-"` để không gạch chân (tên riêng, kính ngữ như ござる). Chạy lại `--steps words` cho tới khi không còn từ nào trong todo.
6. **Kiểm tra căn thời gian**: xem `start`/`end` của các câu trong script. Câu đầu (đọc đề) bắt đầu ở 0, các câu nối tiếp nhau, không có câu nào dài bất thường. Nếu lệch thì chạy lại `--steps align --force --model medium`.
   Khi bản ghi đọc số thứ tự, đặt mốc chia ngay trước tiếng đọc số để câu trước dừng đúng chỗ và câu mới phát cả số. Giữ mốc lời thoại đối với nhóm chỉ có số trên trang in. `python tools/choukai/retime_numbered.py --apply` cập nhật bản trên máy cho cả Nghe hiểu và Nghe giáo trình, đồng thời tạo SQL chỉ chứa mốc chia cần sửa.
7. **Xem trên trang**: dùng `npm run dev` rồi mở `http://localhost:5170/japanese/#<bài>-1`. Bấm phát từng mục, làm thử bài tập, chấm điểm, xem đáp án hiển thị có giống sách không.
8. **Đẩy lên R2 và nạp database**: `python -I tools/choukai/prepare.py <bài> --steps upload`. Bước này cần `R2_*`, lấy từ biến môi trường hoặc `file-transfer/backend/.env`; khóa do người dùng tự cung cấp, Claude không tự nhập.
   - `lesson.json` đưa lên R2 tự bỏ đáp án (trừ câu ví dụ) và thời điểm câu; mỗi câu chấm điểm có thêm `"graded"`. File `lesson.json` trên máy vẫn giữ đủ, đó là bản gốc để sửa.
   - Bước upload cũng ghi `japanese/data/choukai.sql` (hoặc chạy riêng `--steps db`): đáp án vào bảng `jp_key`, thời điểm câu vào `jp_timing`. Người dùng chạy file này trên VPS: `docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < choukai.sql`. Chưa chạy thì bài trên trang thật không chấm được và không nhảy câu được.
   - Thời điểm câu chỉ thêm cho mục chưa có trong database (giữ phần admin đã chỉnh bằng nút "Chỉnh thời gian" trên trang). Căn lại bằng Whisper và muốn ghi đè thì dùng `--steps db --force`.

## Định dạng lesson.json

```jsonc
{
  "id": "27", "title": "第27課",
  "pages": { "exercises": [4, 5], "script": [60, 63], "answers": 134 },   // trang PDF, để tra lại
  "sections": [{
    "no": 2, "track": "A-06", "cd": "CD A-6",
    "question": "{会社|かいしゃ}の{寮|りょう}でできることは{何|なん}ですか。…",   // đề của mục, như trong sách
    "image": "ex2.jpg",                                   // có hình thì ghi, không có thì bỏ
    "vocab": [{ "jp": "{管理人|かんりにん}", "vi": "người quản lý" }],   // ô từ mới in cạnh đề
    "fields": [                                            // các cột trả lời dùng chung cho mọi item
      { "label": "できる？", "options": ["○", "×"] },      // chọn
      { "label": "どうしますか", "type": "text" }           // tự viết
    ],
    "items": [
      { "part": "例1)", "prompt": "インターネット", "answer": ["○", null], "example": true },
      { "part": "1)", "prompt": "…", "answer": ["×", "{休|やす}みの{日|ひ}にする"] }
    ],
    "script": [
      { "part": "", "sp": "", "t": "2. {会社|かいしゃ}の…" },   // dòng đọc đề
      { "part": "例1)", "sp": "A", "t": "{初|はじ}めまして。…" } // sp: người nói A/B/…, "" nếu không ghi
    ]
  }]
}
```

- `options` là nhãn để bấm chọn (`a b c`, `①②③`, `○×`). `choices` (không bắt buộc) là nội dung đầy đủ in trong sách, ví dụ `"a. {毎日|まいにち}"`.
- Mục mà mỗi câu có cột khác nhau: để `"fields": []` và đặt `fields` riêng trong từng item.
- `answer`: mỗi phần tử ứng với một field (cách chấm nằm trong `src/japanese/answers.js`):
  - `"b"` / `"③"` / `"○"`: đáp án của field chọn.
  - `"{悪|わる}い／よくない"`: field viết; các đáp án đúng ngăn cách bằng `／`. Viết bằng chữ Hán hay chỉ viết cách đọc đều được tính đúng.
  - `{ "any": ["{食堂|しょくどう}"], "show": "{大学|だいがく}の{食堂|しょくどう}" }`: đúng nếu câu trả lời có chứa một trong các từ khóa; `show` là đáp án như in trong sách.
  - `null`: không chấm (sách để trống hoặc ghi "—").
- `example: true` dùng cho câu ví dụ (例): câu này hiện sẵn đáp án và không tính điểm.
- `part` của script phải trùng với `part` của item, vì nút "Nghe đoạn này" dựa vào đó để nhảy tới đoạn nghe. Nếu item cần phát một đoạn có `part` khác thì thêm `"listen": "<part của đoạn đó>"` vào item.
- `start`/`end` (bước align) và `w`, `words` (bước words) là do script tự ghi, **không viết tay**.
- Đáp án và `start`/`end` chỉ nằm trong `lesson.json` trên máy; trang thật lấy chúng từ database (xem bước 8).
