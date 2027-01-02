# Sách bài tập Minna II

Chạy lệnh từ hub/frontend. Thư mục riêng japanese/data/.bunkei chứa ảnh nguồn và dữ liệu chữ. Thư mục japanese/data/bunkei chứa dữ liệu đã xử lý cho web và bản xuất.

## Tạo dữ liệu

Dùng Python 3.10+ với NumPy, Pillow, fugashi và unidic-lite. prepare.py đọc ảnh trang nguồn, text.json, passages.json và answers.json từ japanese/data/.bunkei. Nếu cần tạo lại ảnh nguồn từ PDF cùng ấn bản, scan.py dùng thêm pymupdf, opencv-python-headless, onnxruntime và [mô hình nhận dạng tiếng Nhật PP-OCRv4](https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.10.0/onnx/PP-OCRv4/rec/japan_PP-OCRv4_rec_mobile.onnx). Cache OCR phục vụ hiệu đính.

```powershell
python -X utf8 tools/bunkei/prepare.py
node --test test/japanese-bunkei.test.js
npm run dev
```

Nếu chỉ cần thêm hoặc cập nhật gạch chân từ vựng trong các file lesson.json hiện có, chạy
`python -B -X utf8 tools/bunkei/words.py`. Công cụ dùng chung từ điển nghĩa tiếng Việt với Đọc hiểu.

Cần SciPy để nhận diện khoảng trống trên ảnh trang gốc. Chạy `python -B -X utf8 tools/bunkei/export_slots.py` để cập nhật tọa độ xuất trong các file lesson.json hiện có.

Mở /japanese/#work-26-1. Khi phát hành, chạy `python -B -X utf8 tools/bunkei/upload.py` để đưa dữ liệu lên `library/japanese/bunkei/` trong kho R2 riêng. Công cụ dùng cấu hình R2 của file-transfer và giữ nguyên các object ngoài danh sách xuất bản. Ảnh trang sách dùng cho bản xuất. Giao diện làm bài lấy đề và đáp án sách bằng chữ từ lesson.json và dùng ảnh minh họa riêng khi bài yêu cầu quan sát tranh.

## Hiệu đính

- text.json lưu từng nhóm theo số trang và thứ tự nhóm. Mỗi nhóm có example, questions và bank nếu sách có danh sách từ gợi ý. Dùng dấu gạch dưới cho ô nhập, 〔mục A、mục B〕 cho nút chọn và {漢字|かんじ} để sửa cách đọc furigana.
- passages.json lưu đoạn đọc theo số trang. Dùng [a], [b], … để đặt ô nhập ngay trong đoạn.
- layout.txt lưu mốc của nhóm và câu theo tọa độ ảnh 1099 × 1661. answers.json lưu đáp án dưới dạng chữ theo mã bài, mục và nhãn câu. keys.txt lưu mốc dùng để tra lại đáp án trên PDF gốc.
- Giữ ổn định mã bài, số mục và nhãn câu để liên kết với bài làm đã lưu. Sau khi chỉnh dữ liệu, chạy lại prepare.py và kiểm tra xem trước PDF ở những câu có nhiều ô.
