---
name: vocabulary-lesson
description: Tạo hoặc sửa tab Từ vựng của /japanese/ theo sách Ngữ pháp Minna no Nihongo II tiếng Việt, bài 26–50. Giữ nguyên trang sách và gắn phát âm tiếng Nhật vào từng mục từ.
---

# Từ vựng theo giáo trình

Nguồn người dùng cung cấp: `C:/Users/ptvvu/OneDrive/Máy tính/N4/Ngữ pháp.pdf`, 151 trang scan, không có lớp chữ. Chỉ đưa phần **I. Từ vựng** vào tab này, gồm cả từ trong 《会話》 và 《読み物》 tiếp theo; không trộn phần dịch, từ/thông tin tham khảo hoặc giải thích ngữ pháp.

- Bài n có hai trang từ vựng ở PDF `2 + 6 × (n − 26)` và trang kế tiếp, đếm từ 1. Bộ bài 26–50 gồm 50 trang và 1.137 nút phát âm.
- Nội dung sách nằm trong `hub/frontend/japanese/data/vocabulary/<bài>/lesson.json` và hai ảnh `vocabulary-01.jpg`, `vocabulary-02.jpg`, bị Git bỏ qua. Không commit ảnh, bản chép hoặc nhúng nội dung sách vào bundle.
- Trang sách giữ đủ cách đọc, chữ Hán, nhóm động từ, nghĩa tiếng Việt, ví dụ/ngữ cảnh trong ngoặc, ký hiệu và chú thích. Render 190 dpi với `annots=False`. Không dùng văn bản OCR tiếng Việt chưa kiểm tra để thay chữ trong sách.
- `pages` gồm `sourcePage`, `image`, kích thước gốc `width/height` và `entries: [{y, reading}]`. `y` là tâm dòng từ theo tỉ lệ chiều cao cả trang; không tính theo ảnh cắt. `reading` là cách đọc đã so với sách, không phải OCR thô.
- OCR chỉ hỗ trợ tìm dòng. Phải rà bằng mắt từng trang, thêm dòng bị bỏ sót, bỏ dòng tiêu đề và gộp ngữ cảnh nằm ở dòng kế tiếp. Mỗi từ/cụm từ có một nút loa; không đọc I/II/III, dấu ※/*, dấu ~ hay các placeholder. Các cách đọc thay thế có thể nối bằng dấu phẩy trong cùng một nút. So riêng tên người, địa danh, chữ nhỏ ゃゅょっ và dakuten.
- `Vocabulary.jsx` dùng `speak`/`canSpeak` từ `words.jsx`: đây là **giọng máy**, không giả là audio của sách. Bấm loa không lưu tiến độ, đáp án hay tracking. Chỉ nhớ vị trí bài bằng `saveSpot('vocabulary', ...)`.
- Tab chính **Từ vựng**, route `#vocab-26`…`#vocab-50`. Chuyển từ giáo trình/nghe/đọc sang từ vựng mở đúng số bài đang học. Các tab cũ và khóa lưu đáp án giữ nguyên.
- Trang có cỡ 100/125/150%. Màn hình hẹp cuộn ngang bên trong trang sách để giữ chữ rõ và đúng cột. Nút loa có nhãn phát âm và viền focus khi dùng bàn phím.

Chạy từ `hub/frontend`:

```powershell
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --pdf "C:/Users/ptvvu/OneDrive/Máy tính/N4/Ngữ pháp.pdf" --steps images,validate
npm test
npm run build
```

`prepare.py` xác thực trang nguồn, vị trí loa, cách đọc và kích thước ảnh trước khi tạo index. Không sinh SQL: từ vựng không có course chấm bài/tiến độ. Production dùng đăng nhập và API ký link media hiện có.

Chỉ upload khi người dùng yêu cầu:

```powershell
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps upload
```

Upload tới R2 `library/japanese/vocabulary/`, bỏ qua file không đổi, không xóa file cũ. Không in thông tin đăng nhập hoặc khóa R2.
