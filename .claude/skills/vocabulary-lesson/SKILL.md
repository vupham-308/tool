---
name: vocabulary-lesson
description: Số hóa phần từ vựng Minna no Nihongo II tiếng Việt, bài 26–50, thành bảng chữ có phát âm trong /japanese/.
---

# Từ vựng theo giáo trình

Nguồn người dùng cung cấp: `C:/Users/ptvvu/OneDrive/Máy tính/N4/Ngữ pháp.pdf`, 151 trang scan, không có lớp chữ. Chỉ đưa phần **I. Từ vựng** vào tab này, gồm cả từ trong 《会話》 và 《読み物》 tiếp theo; không trộn phần dịch, từ/thông tin tham khảo hoặc giải thích ngữ pháp.

- Bài n có hai trang từ vựng ở PDF `2 + 6 × (n − 26)` và trang kế tiếp, đếm từ 1. Bộ bài 26–50 gồm 50 trang và 1.137 nút phát âm.
- Nội dung chữ nằm trong `hub/frontend/japanese/data/vocabulary/<bài>/lesson.json`, bị Git bỏ qua. Ảnh scan chỉ dùng để đối chiếu nguồn.
- Giữ thứ tự sách trong bảng ba cột cách đọc, chữ Hán/cách viết và nghĩa tiếng Việt. Giữ nhóm động từ, ngữ cảnh trong ngoặc, ký hiệu và chú thích trong nội dung các ô.
- Dữ liệu `schema: 2` có `pages: [{sourcePage, entries}]` và `sections: []`. Mỗi mục có `section` (Từ vựng chính, Hội thoại hoặc Đọc thêm), `kana` (dòng cách đọc hiển thị), `kanji` (có thể rỗng), `meaning` và `reading` để phát âm.
- OCR chỉ hỗ trợ tìm dòng. Phải rà bằng mắt từng trang, thêm dòng bị bỏ sót, bỏ dòng tiêu đề và gộp ngữ cảnh nằm ở dòng kế tiếp. Mỗi từ/cụm từ có một nút loa; không đọc I/II/III, dấu ※/*, dấu ~ hay các placeholder. Các cách đọc thay thế có thể nối bằng dấu phẩy trong cùng một nút. So riêng tên người, địa danh, chữ nhỏ ゃゅょっ và dakuten.
- `Vocabulary.jsx` dùng `speak`/`canSpeak` từ `words.jsx` để phát âm bằng giọng máy. Thanh âm lượng dùng chung cho các nút loa trong tab, lưu trong trình duyệt với khóa `jp-vocabulary-volume`. Vị trí bài dùng `saveSpot('vocabulary', ...)`.
- Tab chính **Từ vựng**, route `#vocab-26`…`#vocab-50`. Chuyển từ giáo trình/nghe/đọc sang từ vựng mở đúng số bài đang học. Các tab cũ và khóa lưu đáp án giữ nguyên.
- Nút sao chép ở mỗi dòng lấy cách đọc, chữ Hán nếu có và nghĩa tiếng Việt, ngăn cách bằng dấu gạch ngang dài. Nhấp đúp vào nội dung dòng dùng cùng thao tác phát âm với nút loa. Trên điện thoại, nghĩa và nút sao chép nằm dưới cách đọc và cách viết.

Chạy từ `hub/frontend`:

```powershell
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps validate
npm test
npm run build
```

`prepare.py` xác thực hai trang nguồn, nội dung các cột, nhóm mục và cách đọc trước khi tạo index. Production dùng đăng nhập và API ký link media hiện có.

Chỉ upload khi người dùng yêu cầu:

```powershell
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps upload
```

Upload gửi `index.json` và các `lesson.json` tới R2 `library/japanese/vocabulary/`, bỏ qua file không đổi. Ảnh cũ trên R2 vẫn được giữ.
