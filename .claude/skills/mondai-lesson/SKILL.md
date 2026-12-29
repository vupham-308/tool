---
name: mondai-lesson
description: Tạo hoặc sửa bài tập nghe 問題 của Minna no Nihongo II (Honsatsu, bài 26–50) trong Giáo trình → Bài tập của trang /japanese/ trong hub. Dùng khi người dùng nhờ sửa script, thời điểm hoặc đáp án bài nghe giáo trình, "Mondai", "Honsatsu nghe".
---

# Bài tập nghe giáo trình (Honsatsu 問題) cho /japanese/

**Giáo trình → Bài tập → Bài 1 hoặc Bài 2** dùng course `mondai` và mở qua `#hon-<bài>-m<mục>`. Định dạng `lesson.json` và thành phần `ListeningLesson` dùng chung với Nghe hiểu (xem skill `choukai-lesson`).

Phần 問題 1/2 tải bài làm, điểm và thời điểm từ course `mondai`. Liên kết cũ `#mon-<bài>-<mục>` mở bài nghe tương ứng trong Giáo trình. Phần hội thoại 会話 thuộc quy trình giáo trình trọn bài. [Skill Honsatsu](../honsatsu-lesson/SKILL.md)

| Đường dẫn (trong `hub/frontend/`) | Là gì |
|---|---|
| `tools/mondai/prepare.py` | audio, images, align, words, upload, db. Gọi lại hàm của `tools/choukai/prepare.py`. **Docstring đầu file là nguồn chính xác nhất.** |
| `japanese/data/mondai/<bài>/` | `lesson.json`, `CDNN.mp3`, `CDNN.words.json` |
| `tools/choukai/vocab-vi.json` | nghĩa tiếng Việt, dùng chung; `"mon<bài>:từ"` = nghĩa riêng |

`japanese/data/` bị `.gitignore`, nội dung có bản quyền: **không commit**.

## Nguồn

Thư mục sách `C:/Users/ptvvu/OneDrive/Máy tính/N4` (hỏi lại nếu khác):
- `Giáo trình Minna no Nihongo II (Honsatsu).pdf`: scan, không có lớp chữ, 335 trang (đếm từ 0). Tên có dấu: mở bằng `glob('*.pdf')` rồi lọc `'Honsatsu'`.
- `Nghe Honsatsu/minna_shokyu_2_NNN.mp3`: 3 file mỗi bài. Bài *n*: `3(n-26)+1` = 会話 (không dùng), `3(n-26)+2` = 問題 1, `3(n-26)+3` = 問題 2. Số file = số CD in trong sách (CD02, CD03…), nên `track` = `"CD02"`.
- **Script + đáp án**: phần 「問題のスクリプト、解答例」 trang PDF 297–325 (bài 26 trang 297, bài 50 trang 324–325). Mỗi bài: `1.` câu hỏi + `……例：` câu trả lời mẫu, `2.` hội thoại 男/女 + câu ★ + đáp án ( ○ / × ), sau đó 3.–8. là bài viết (không phải nghe, bỏ qua).
- **Trang 問題** trong bài (chỉ có chỗ trống, không có đề): bài 26–30 ở trang `22+8(n-26)+6`; từ bài 31 lệch dần (bài 33 ở trang 86), tìm bằng mắt khi cần. Thường không cần, trừ khi câu hỏi dựa vào chữ / hình in sẵn (bài 33 câu 1: 「みんなの日本語」 → đặt vào `prompt`).

## lesson.json

Danh sách Bài 1–8 xếp dọc bên trái. Câu `question` được đưa lên tiêu đề nội dung kèm chú thích tiếng Việt. Honsatsu truyền `showQuestion={false}` để ẩn khung đề bị lặp.

```jsonc
{ "id": "26", "title": "第26課", "pages": { "mondai": [28, 28], "script": [297, 297] },
  "sections": [
  { "no": 1, "track": "CD02", "cd": "CD02", "open": true,                 // 問題 1: tự trả lời, không chấm
    "question": "{質問|しつもん}を{聞|き}いて、{答|こた}えてください。",
    "fields": [{ "type": "text" }],
    "items": [{ "part": "1)", "answer": [null], "sample": "{例|れい}：{一人|ひとり}で…" }],   // sample = 解答例, hiện ở "Câu trả lời mẫu"
    "script": [{ "part": "", "sp": "", "t": "{第|だい}26{課|か}　{問題|もんだい}　1{番|ばん}" },   // dòng CD đọc mở đầu
               { "part": "1)", "sp": "", "t": "{日本語|にほんご}が…" }] },
  { "no": 2, "track": "CD03", "cd": "CD03",
    "question": "{会話|かいわ}を{聞|き}いて、{正|ただ}しいものに○、…",
    "fields": [{ "options": ["○", "×"] }],
    "items": [{ "part": "1)", "answer": ["○"] }],
    "script": [{ "part": "", "sp": "", "t": "2{番|ばん}" },
               { "part": "1)", "sp": "{女|おんな}", "t": "…" },          // sp: 女 / 男 / 女1 / 男の子…, có furigana
               { "part": "1)", "sp": "★", "t": "ミラーさんは…" }] }]      // câu ★ CD đọc, nằm cuối đoạn
}
```

Furigana `{漢字|かな}` cho **mọi** chữ Hán. `start`/`end`, `w`, `words` do script ghi, không viết tay.

## Quy trình

1. Render trang script của bài (pymupdf, rộng ~1300 px) và đọc.
2. Viết `lesson.json` (cách nhanh: một file Python nhỏ dựng hai section như trên; khi chạy lại, giữ `start`/`end` nếu script không đổi).
3. Chạy ở `hub/frontend`:
   ```
   python -I tools/mondai/prepare.py <bài> --book "<thư mục sách>"          # audio, images, align
   python -I tools/mondai/prepare.py <bài> --steps words
   ```
   Align in "khớp x/y ký tự"; dưới ~70% thì xem lại chữ hoặc `--steps align --force --model medium`.
   Mốc đầu mỗi câu nghe bao gồm tiếng đọc số thứ tự. Ví dụ 「に」 thuộc đầu câu 2, kể cả khi có tiếng chuông trước lời thoại. Để căn lại toàn bộ bài từ audio và cache đã có, chạy `python tools/choukai/retime_numbered.py --apply` trong `hub/frontend`. File `japanese/data/numbered-boundaries.sql` chỉ chỉnh thời điểm hai đầu mốc trong `jp_timing`.
   Tiếng báo 440 Hz mở đầu câu ★. Mốc cuối lời thoại trước trùng mốc đầu câu ★ và nằm ngay trước tiếng báo. Dùng `python tools/choukai/retime_numbered.py --star-cues --apply` để sửa các bài đã nhập và tạo `japanese/data/star-cue-boundaries.sql`.
4. Nghĩa từ: thêm từ trong `tools/mondai/vocab-todo.json` vào `tools/choukai/vocab-vi.json`, chạy lại `--steps words` tới khi rỗng.
5. Mở `http://localhost:5170/japanese/#hon-<bài>-m1` (launch config `hub`) để thử phát từng câu, câu trả lời mẫu và chấm ○× ở Bài 2.
6. Đẩy lên (chỉ khi người dùng bảo): `--steps upload` (R2 `library/japanese/mondai/`, khóa `R2_*` do người dùng cung cấp, Claude không tự nhập) rồi người dùng chạy `japanese/data/mondai.sql` trên VPS:
   `docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < mondai.sql`

## Đã làm

Bài 26–50 (lesson.json, audio, align, words) trên máy; chưa đẩy R2 / database.
