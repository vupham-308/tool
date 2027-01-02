---
name: honsatsu-lesson
description: Tạo hoặc sửa một bài giáo trình chính Minna no Nihongo II Honsatsu đầy đủ trong tab Giáo trình của /japanese/: 文型, 会話, 練習 B/C, 問題 1–8. Giữ nguyên thứ tự sách, dùng lại bài nghe mondai, nhập dữ liệu có furigana, cắt tranh, căn audio, tạo đáp án server và kiểm tra giao diện. Dùng khi người dùng yêu cầu số hóa trọn bài Honsatsu hoặc mở rộng bài mẫu 34.
---

# Giáo trình Honsatsu đầy đủ cho /japanese/

## Phạm vi và các phần liên quan

- Tab **Giáo trình**, course `honsatsu`, URL `#hon-34-models`.
- 問題 1/2 nằm trong **Giáo trình → Bài tập** và tiếp tục dùng dữ liệu, audio, đáp án, tiến độ và thời điểm của course `mondai`.
- Các sách nghe/đọc bổ trợ `choukai`, `dokkai` vẫn độc lập. Cùng số bài không có nghĩa là cùng bài tập.
- Tab chính **Từ vựng** (`#vocab-26`…`#vocab-50`) lấy phần I của sách Ngữ pháp tiếng Việt, có nút loa theo từng dòng; xem [vocabulary-lesson](../vocabulary-lesson/SKILL.md). Chuyển sang tab này mở đúng số bài hiện tại, không đổi nội dung hay khóa lưu đáp án Honsatsu.
- Đọc skill `mondai-lesson` khi sửa 問題 1/2; `choukai-lesson` giải thích các helper dùng chung về audio, align, words, R2 và SQL.

| Đường dẫn từ gốc repo | Vai trò |
|---|---|
| `hub/frontend/src/japanese/Honsatsu.jsx` | Tải bài, mẫu câu, hội thoại theo vai, luyện B/C, bài tập, lưu đáp án |
| `hub/frontend/src/japanese/honsatsu.js` | Route, định danh mục, thay đổi đáp án |
| `hub/frontend/src/japanese/honsatsu.css` | CSS giới hạn trong `.hon` |
| `hub/frontend/src/japanese/Choukai.jsx` | `ListeningLesson`, phần nghe có thể nhúng; giữ mặc định cũ |
| `hub/frontend/src/japanese/Player.jsx` | Audio + script + chỉnh thời gian; `concealedSpeakers` ẩn chữ của vai đang luyện |
| `hub/frontend/tools/honsatsu/prepare.py` | Validate, audio, cắt ảnh, align, words, index, SQL và upload |
| `hub/frontend/tools/honsatsu/crops.json` | Vùng cắt tranh; **trang PDF đếm từ 1**, tọa độ theo tỷ lệ trang 0–1 |
| `hub/frontend/japanese/data/honsatsu/<bài>/lesson.json` | Nội dung đầy đủ trên máy: đáp án và thời điểm còn nguyên |
| `hub/frontend/japanese/data/honsatsu.sql` | Đáp án và thời điểm dùng cho máy chủ |

Nội dung sách, tranh và audio ở `japanese/data/` bị Git bỏ qua: **không commit và không nhúng vào JS build**. Script chuẩn bị được commit chỉ chứa logic và tọa độ; không chép toàn bộ sách vào script trong `tools/`.

## Nguồn và bài mẫu 34

Nguồn người dùng đã cung cấp: `C:/Users/ptvvu/OneDrive/Máy tính/N4`.

- PDF có `Honsatsu` trong tên, 335 trang, là scan. Tìm bằng `Path.glob('*.pdf')` để tránh khác biệt Unicode tên file.
- Bài **34**: **PDF 89–96**, số trang in **68–75**, tất cả số này **đếm từ 1**.
- Văn bản và đáp án 問題: **PDF 307–308** (đếm từ 1). Các skill cũ có chỗ dùng số trang từ 0; phải quy đổi trước khi render.
- `Nghe Honsatsu/minna_shokyu_2_025.mp3`: 会話/CD25.
- `mondai/34/CD26.mp3`, `CD27.mp3`: 問題 1/2, đã có trong bộ dữ liệu mondai.
- Bài mẫu sau chỉnh sửa có **19 mục**: 1 mục mẫu câu, 1 hội thoại, B1–6, C1–3, 問題1–8. **Không có Tổng quan, khối 例文 hay Luyện A** theo yêu cầu người dùng. Các mục task riêng có tổng **48 câu**, không tính câu nằm trong mondai hoặc biến thể luyện hội thoại. B5 có hai ô cho mỗi cặp tranh.

## Định dạng dữ liệu

### Bộ bài 37–50

- Trang PDF đầu tiên của các bài 37 đến 50 lần lượt là 117, 125, 133, 141, 151, 159, 167, 175, 183, 193, 201, 209, 217, 225. Số trang in bằng số trang PDF trừ 21. Mỗi bài dùng hai trang B và hai trang 問題 cho bản xuất.
- CD hội thoại dùng số `3 × (bài − 26) + 1` (CD34 đến CD73). Hai CD kế tiếp thuộc course `mondai`. Giữ mốc bắt đầu/kết thúc từ ghi âm gốc cho từng lượt Kaiwa và bật `publishTiming`.
- Luyện B và Giao tiếp C bài 39–50 dùng đề bằng chữ có furigana. Luyện B có 86 mục với đáp án mẫu biên soạn theo đề. `referenceSample: true` giúp giao diện gọi đúng tên đáp án do ứng dụng biên soạn. C có 36 mục, mỗi mục gồm mẫu và hai biến thể theo gợi ý trong sách. `variant.image` giữ tranh riêng của tình huống được minh họa; `section.image` dùng cho tranh chung.
- Một số phần Bài tập còn dùng trích đoạn đề gốc. `item.promptImage` là ảnh chữ đề theo từng câu, hiển thị ngay trên ô trả lời. `section.sourceImages` giữ phần nguồn bổ sung hoặc phần tiếp theo trên trang kế. Dùng `item.image` cho tranh riêng của câu và giữ sơ đồ dùng chung ở cấp section.
- Bài 39 B2 có bốn câu; câu 4 bổ sung ở cuối danh sách. Bài 47 B6 dùng khóa section 26, bốn câu và vùng trả lời trên trang in 184. Các khóa và chỉ số cũ của Luyện B/C tiếp tục trỏ tới cùng câu.
- Khi chuyển một câu từ trích đoạn sang văn bản, đối chiếu với PDF, giữ khóa section và chỉ số item, rồi cập nhật vùng xuất tương ứng. Chỉ bật đối chiếu tự động khi đã xác nhận được tham chiếu. Dùng `passage` khi đã nhập bài đọc để hỗ trợ tra nghĩa và phát âm. Các mẫu và biến thể C cần đối chiếu cả chữ lẫn người nói với trang nguồn.

### Bộ bài 26–33 và 35–36 đã nhập

Cấu trúc theo từng bài trong sách, không ép số mục giống bài 34. Riêng 26–33 có tổng 158 mục và 395 câu task riêng (không tính câu mondai và lượt luyện C), 135 ảnh cắt, 8 file hội thoại có timing từng dòng. Bài 35–36 bổ sung 39 mục và 108 câu task riêng. Giữ `publishTiming: true` trên các section 会話 này.

| Bài | Trang PDF (từ 1) | Trang in | Luyện B | Luyện C | 問題 | CD hội thoại / nghe 1–2 |
|---|---|---|---|---|---|---|
| 26 | 23–30 | 2–9 | 1–7 | 1–3 | 1–8 | 01 / 02–03 |
| 27 | 31–38 | 10–17 | 1–7 | 1–3 | 1–8 | 04 / 05–06 |
| 28 | 39–46 | 18–25 | 1–6 | 1–3 | 1–7 | 07 / 08–09 |
| 29 | 47–54 | 26–33 | 1–7 | 1–3 | 1–9 | 10 / 11–12 |
| 30 | 55–62 | 34–41 | 1–6 | 1–3 | 1–8 | 13 / 14–15 |
| 31 | 65–72 | 44–51 | 1–8 | 1–3 | 1–8 | 16 / 17–18 |
| 32 | 73–80 | 52–59 | 1–6 | 1–3 | 1–7 | 19 / 20–21 |
| 33 | 81–88 | 60–67 | 1–8 | 1–3 | 1–8 | 22 / 23–24 |
| 35 | 97–104 | 76–83 | 1–7 | 1–3 | 1–8 | 28 / 29–30 |
| 36 | 109–116 | 88–95 | 1–7 | 1–3 | 1–7 | 31 / 32–33 |

- PDF 63–64 là phần ôn tập, không thuộc bài 31. Đáp án/script cuối sách cho 26–33 ở PDF 298–307; dùng đáp án chính thức thay vì chữ viết tay trên trang bài tập.
- Bài 35–36 dùng đáp án chính thức ở PDF 309–310. PDF 105–108 là phần ôn tập/tổng hợp, không thuộc bài 36. Bài 35 có 64 câu task riêng, bài 36 có 44; mỗi bài có 9 ảnh cắt cho hội thoại, B và C. Kaiwa dùng audio thật CD28/CD31, có `publishTiming: true`; 問題1/2 tiếp tục đọc course `mondai` đã có.
- Bài 35 問題3 có 13 hàng: 9 động từ đầu cần hai dạng, 4 tính từ/danh từ cuối chỉ một dạng. Bài 36 問題6 có hai ô cho phương tiện và khả năng ở từng thời kỳ. Giữ nguyên số item/field khi lưu/chấm/xuất. So lại furigana cửa 開く là あく, đàn 弾ける là ひける; hình vòi nước bài 35 B2 quay sang trái.
- Render/cắt tranh bằng `annots=False` để bỏ ghi chú, đáp án viết tay và vòng tròn của người đọc PDF. Không xóa dấu cấm hay ký hiệu in trong ảnh gốc.
- Bài 29 問題8 và bài 30 問題7 có ba tranh lựa chọn: cắt mỗi tranh riêng, lưu theo thứ tự vào `section.images`, chọn đáp án 1/2/3 ở cùng câu hỏi. `honAssets` tải các ảnh này; mỗi ảnh mở lớn ngay trong trang.
- Bảng chia động từ giữ một item cho mỗi động từ, nhiều field nếu sách yêu cầu nhiều dạng. Lịch công tác/lịch tháng/phòng chung là một sơ đồ dùng chung, không cắt mất dữ kiện vị trí hoặc thời gian.
- Ô trả lời tiếng Nhật dùng `KanaAnswer` để hiện hiragana và gạch chân cụm đang gõ. Chữ `n` ở cuối hiện tạm thành `ん` và vẫn có thể ghép nguyên âm tiếp theo. Khi có gợi ý, phím → chọn katakana, phím ← quay lại hiragana. Tab và Enter chốt lựa chọn, Space chốt và thêm một khoảng cách. Khi bộ gõ hệ điều hành đang ghép romaji, ô hiển thị hiragana dự kiến và ghi giá trị chuyển đổi khi bộ gõ chốt.
- Khi bật chế độ gõ hiragana, dấu chấm và dấu phẩy dạng Latin được đổi sang `。` và `、`.
- Gõ `-` sau kana để nhập dấu kéo dài âm `ー` trong cùng cụm. Ví dụ `mi-thingu` rồi → xác nhận `ミーティング`. Dấu trừ giữa các số giữ nguyên.
- Kiểm tra ô tự gõ để hiện đáp án trong sách, chỉ tính điểm cho các ô chọn. Làm lại một câu hoặc cả bài mở lại các ô với đáp án đã nhập hoặc đã chọn. Khi làm lại một câu, giữ nguyên các câu khác và chỉ lưu câu đang sửa khi kiểm tra lại thành công.
- Tick xanh báo ô tự gõ khớp chữ sách hoặc cách đọc furigana sau khi chuẩn hóa kana và bỏ qua khoảng trắng, dấu phẩy, dấu ba chấm và dấu cuối câu. Các cách viết khác vẫn hiện đáp án để tự đối chiếu. Sửa cách đọc sai trong dữ liệu đáp án, giữ nguyên quy tắc so khớp kana.
- **Sách bài tập (`bunkei`)** dùng cùng `matchesReference` và tick xanh trước dòng **Đáp án trong sách** ngay dưới từng câu. Kiểm tra cả mục hiển thị kết quả từng ô tại câu tương ứng và tổng điểm ở cuối. Tính điểm trợ từ và lựa chọn. Câu tự viết hiện đáp án để đối chiếu.
- Khi số hóa Sách bài tập, giữ nguyên trường `text` để chấm và xuất. Sinh `textDisplay` bằng bộ tách cụm chung trong `tools/japanese_spacing.py`, giữ nguyên ruby, số ô và các lựa chọn. Đối chiếu furigana cùng đáp án với PDF gốc, dùng `／` giữa các đáp án tương đương. JSON riêng của Sách bài tập được phát hành qua R2.
- Khi xuất **Sách bài tập**, ưu tiên điền vào ô trống gốc, kể cả ô trong bảng chia động từ. Khai báo một `slots` cho mỗi ô, đúng thứ tự nhập. Dùng `tools/bunkei/table_slots.py` cho các bảng đã đối chiếu với trang sách. Đo đáp án bằng font xuất thực tế. Chỉ chèn dòng dưới câu hoặc dưới bảng khi đáp án vẫn quá dài sau khi thử cỡ chữ nhỏ, hoặc khi sách không có ô điền tương ứng. Kiểm tra các ô trống bên trái và bên phải để tránh ghi đè chữ sách.
- Dùng `tools/bunkei/export_slots.py` để tìm thêm dòng kẻ và cặp ngoặc trống trên ảnh gốc. Với câu có nhiều ô, có thể dùng `null` ở vị trí chưa xác minh được, các ô có tọa độ vẫn điền tại chỗ. Giữ thứ tự field giữa phần làm bài và bản xuất. Các mục chọn phương án in sẵn cần tọa độ từng lựa chọn trước khi khoanh trên ảnh.
- Mỗi tài khoản giữ lần kiểm tra mới nhất cho mỗi mục. Tải lại kết quả để hiển thị không tạo lần kiểm tra mới.
- Chạy `prepare.py 26-50 --steps spacing,validate` để sinh `promptDisplay` với khoảng cách theo cụm. Đây là cách trình bày, giữ `prompt` gốc để dùng khi xuất bài làm và giữ nguyên các chỉ số ô trả lời.
- Đọc hiểu có `passageWords` và nghĩa từ đầy đủ; ghép furigana cho từ ghép thực sự, không ghép nhầm các từ liền nhau như 毎日＋運動, 今＋友達, 最近＋体. Kiểm tra cách đọc 非常袋 là ひじょうぶくろ.
- CLI nhận khoảng bài, ví dụ `prepare.py 26-33 --steps validate,db`. Chuẩn bị/kiểm tra từng bài trước; SQL chung và upload toàn thư mục chỉ chạy một lần sau khi tất cả bài thành công. `--steps upload` vẫn đẩy cả cây honsatsu (gồm bài 34), không xóa file R2 dư.

Root: `schema: 1`, `id`, `title`, `subtitle`, `description`, `source`, `goals`, `vocab`, `sections`, `words` khi đã chạy tách từ.

Mỗi section có `no` là khóa số **ổn định** (1–99), `slug` chữ thường/số để điều hướng, `tab`, `label`, `title`, `page` là trang in, `kind`, `fields`, `items`, `script`. Ba mảng cuối để `[]` nếu không dùng.

Các loại:

- `models`: `patterns` gồm `id`, `label`, `form`, `meaning`, `rule`, `example`, `vi`, `practice` (slug B phù hợp). Không hiển thị hoặc nhập lại khối 例文 riêng.
- `dialogue`: `track`, `roles`, `image`, `heading`, `context`, `script`. Mỗi dòng có `sp`, `t`, `part`; thời điểm và `w` do công cụ sinh.
- `builder`/A không thuộc cấu trúc hiện tại. `honSections` lọc các mục này từ dữ liệu cũ; giữ nguyên progress đã lưu, không tái sử dụng khóa 11–14 cho mục khác.
- `roleplay`: `variants` gồm `label` và `turns` có `sp: A/B`, `t`. Gồm mẫu và tất cả biến thể sách. Có thể thêm `image`. Người học chọn vai, mở câu mẫu và lưu bản viết.
- `task`: dùng `items/fields/answer` tương thích `answers.js` và `GradeService`. `prompt`, `example`, `instruction`, `image`, `passage`, `grammar` tùy mục. Item có thể có fields riêng, `sample`, `hint`, `explanation`, **`image`/`imageAlt` riêng cho câu đó**. Tranh ví dụ dùng **`section.exampleImage`**. Mỗi answer ứng với đúng một field.
- Phần nghe dùng `course: 'mondai'`, `no: 1/2`, `kind: 'listening'`. **Không** chép audio hay answer từ mondai sang JSON honsatsu.

Phân bố khóa bài 34: mondai 1/2; models 3; dialogue 4; 11–14 dành riêng cho A cũ (không hiển thị); B 21–26; C 31–33; 問題3–8 là 43–48. Không đổi khóa khi đổi thứ tự hiển thị; tiến độ và SQL dùng các số này.

## Quy tắc nội dung và chấm bài

1. Render toàn bộ trang liên quan ở 150–220 dpi, đọc cả trang rồi mới tách tranh. Không suy đoán chữ hoặc nội dung tranh từ ảnh nhỏ. Kiểm tra lại **ảnh đã cắt**; đủ số câu, cạnh tranh và chi tiết quan trọng.
2. Giữ nguyên đề và thứ tự câu trong sách. Giải thích tiếng Việt, gợi ý và câu mẫu ứng dụng phải được nhận diện là phần bổ sung. Không sửa nội dung bài đọc hoặc đổi nhân vật/tình huống.
3. Mọi chữ Hán có furigana `{漢字|かな}`. Nếu tạo gợi ý đọc bằng Fugashi, phải so lại cách đọc với sách; kiểm tra tên người, số đếm, counters và từ nhiều cách đọc.
4. Máy chủ chấm điểm các ô chọn. Ô tự gõ hiện đáp án trong sách từ cùng API để người học đối chiếu. Dùng `／` để ghi các phương án tương đương trong đáp án tham khảo.
5. Nói/viết mở: `open: true`, mỗi answer là `null`; `sample` chỉ là câu tham khảo. Lưu bài làm để đối chiếu câu mẫu; không tạo nút tự đánh dấu hoặc cho điểm đúng/sai giả. Bài 34 問題8 là mở; B3 là biến đổi câu có đáp án xác định.
6. Bài có nhiều tranh **phải cắt riêng từng câu**, không đặt nguyên dải tranh ở đầu bài. Bài 34 có **25 tranh câu hỏi và 6 tranh ví dụ** riêng, tương ứng B2/B5/B6/問題3/4/7. Cắt trực tiếp từ PDF, có thể đặt `dpi: 240` trong crops.json; xem lại mọi ảnh đã cắt. B5 và B6 giữ cả hai trạng thái/hành động liên quan trong một tranh câu hỏi. 問題7: thứ tự ảnh gốc 1,3,4,5 ứng với bốn item, hình thứ hai là ví dụ. Giữ nguyên thứ tự item dùng để chấm/lưu.
7. Ghi chú điền trong ngoặc phải rõ cần nhập từ, đoạn câu hay cả câu. Với một tranh có hai trạng thái, nhập **cả hai** (bài 34 B5). 問題7 giữ hình thứ hai là ví dụ 1 và chỉ chấm bốn hình còn lại.
8. Chỉ dùng audio sách khi có file thật. Nút đọc cho C dùng `speechSynthesis` phải ghi **Đọc bằng giọng máy**. Không tạo thời điểm giả hoặc nói TTS là audio sách.
9. Tab Ẩn giấu tất cả `.jt`, cả dòng không có người nói. Vai được chọn vẫn bị ẩn trong chế độ Chữ/Furigana; giữ hàng và nền đánh dấu để theo dõi audio.

## Lưu bài làm và đánh dấu bài nghe mở

Chỉ bài nghe câu hỏi mở có nút **Đánh dấu là đã hoàn thành**. Người học có thể bỏ dấu hoặc tiếp tục chỉnh câu trả lời. Xem mẫu câu, nghe audio và chọn vai không tự đánh dấu hoàn thành.

Tận dụng `course('honsatsu')` và `course('mondai')` của `api.js`: chỉ lưu khi người học nhập/chọn đáp án, localStorage trước rồi đồng bộ tài khoản. Giữ các khóa item/section hiện có và chấm bài theo đáp án như cũ.

- Không tạo `picks._done`. `answerPicks` bỏ metadata này khi lưu/gửi; bản ghi legacy chỉ có `_done` được bỏ qua khi flush, không gửi record rỗng lên server.
- Trạng thái đánh dấu thủ công dùng `completed` trong giao diện và được đồng bộ dưới khóa `_completed` trong dữ liệu tiến độ. Khóa này được tách khỏi các ô trả lời khi đọc, chấm hoặc xuất bài.
- Xóa nội dung một ô đã nhập vẫn phải đồng bộ, để đáp án cũ không tự xuất hiện lại. Không nhầm thao tác xóa đáp án với việc chưa từng làm bài.
- Không tự xóa dữ liệu tài khoản đã tồn tại. Chỉ bỏ hiển thị tracking và ngừng ghi các marker mới.
- `checked/ok/all/result` phục vụ chấm bài có đáp án, không dùng để suy ra phần trăm hoàn thành.
- Vị trí mở gần nhất (`saveSpot`) và cài đặt player là tiện ích giao diện riêng, không phải trạng thái hoàn thành bài.

## Bố cục luyện tập

- Trên desktop, danh sách Vận dụng 1–6 (và Giao tiếp 1–3) xếp **dọc ở cột trái**, nội dung mục đang chọn ở cột phải. Nhóm B/C vẫn nằm phía trên; giữ sidebar khi cuộn bài dài.
- Trong từng câu có tranh, **ảnh nhỏ ở bên trái**, câu hỏi, ô nhập và phản hồi chấm bài ở bên phải. Ảnh không vượt 164px rộng / 180px cao trên desktop, vẫn có liên kết phóng to bản gốc. Ví dụ có tranh dùng cùng cách trình bày.
- Màn hình nhỏ chuyển danh sách mục lên trên thành lưới gọn; ảnh trong từng câu thu về cột 96px để ô trả lời vẫn nằm sát nội dung. Không tạo cuộn ngang toàn trang.
- Bài tập 問題1–8 cũng dùng sidebar dọc ở cột trái như luyện tập. Header nội dung dùng đề tiếng Nhật và chú thích tiếng Việt phía dưới; bỏ khối lặp số bài/số trang/tiêu đề tiếng Việt bên trái khi đã có đề Nhật. Không giữ khung đề riêng phía dưới. `ListeningLesson` nhận `showQuestion={false}` chỉ khi nhúng Honsatsu, vẫn giữ tranh/legends/từ vựng nếu có. Tab nghe cũ giữ mặc định.
- Mọi hướng dẫn làm bài dùng `instructionJa` có furigana và `instruction` chú thích tiếng Việt. Hướng dẫn bổ sung do ứng dụng biên soạn phải giữ đủ nghĩa, không giả là trích nguyên văn sách. Với 問題1/2 lấy tiếng Nhật từ `mondai.section.question`. Không lặp hướng dẫn trong panel bài tập. Prompt/ví dụ diễn giải bằng tiếng Việt có bản Nhật và `promptVi`/`exampleVi` đi kèm.
- `Picture` mở ảnh lớn bằng `<dialog>` trong trang, không mở tab/link R2. Dùng lại URL ảnh đã tải; đóng bằng nút Đóng, Esc hoặc bấm nền. Giữ focus khi đóng và giới hạn ảnh theo viewport trên mobile.
- Bài đọc xếp thứ tự tranh (bài 34 問題7): chỉ giữ số tranh, ảnh và lựa chọn trả lời; không thêm miêu tả hành động trong tranh bằng tiếng Nhật hoặc tiếng Việt. Giữ nguyên hướng dẫn chung, bài đọc và đáp án.

## Ô nhập ngay trong câu

- Dạng điền chỗ trống có đủ số ô text tương ứng `（　）` phải hiển thị **[ô nhập] あとで、[ô nhập]。** ngay trong câu, giữ nguyên từ nối, dấu câu và furigana. Không lặp lại câu chứa ngoặc trống rồi đặt các input thành hàng riêng phía dưới.
- `inlineParts` chỉ áp dụng khi số khoảng trống khớp số field text; không đổi UI cho trắc nghiệm, văn bản tự do hoặc ngoặc có nội dung thật. Khóa item/field và cách lưu/chấm không đổi.
- Độ rộng mặc định theo đáp án chính trong sách, bỏ furigana và bỏ các phương án tương đương sau `／`, cộng khoảng 0,5em và padding. `prepare.py` sinh `item.answerWidths` (số em từng ô) trong mọi lần chuẩn bị/upload; metadata kích thước được giữ trên R2, đáp án vẫn chỉ ở DB.
- `InlineAnswer` đo độ rộng glyph của nội dung người học nhập (kể cả kana/kanji/IME), tự giãn khi vượt độ rộng ban đầu và co lại khi xóa. Giới hạn trong khung câu trên mobile; khi hết bề ngang thì xuống dòng tự nhiên, không làm trang tràn ngang.

## Tra từ trong đọc hiểu

- Đoạn `section.passage` dùng `ScriptText` và `WordCard` chung với bài nghe: bấm từ có gạch chân để xem nghĩa tiếng Việt, cách đọc, nghe phát âm bằng giọng máy và lưu flashcard.
- `prepare.py --steps words` tách cả script và passage trong cùng lượt, sinh `section.passageWords` theo vị trí trong chữ không furigana và gộp nghĩa vào `lesson.words`. Không thay thế hoặc làm mất từ vựng của hội thoại. Bổ sung nghĩa còn thiếu trong `tools/choukai/vocab-vi.json`, chạy lại tới khi hết todo.
- Giữ furigana và xuống dòng của bài đọc; thẻ nghĩa phải nằm trong khung đọc trên desktop/mobile. Thay đổi dữ liệu tra từ cần upload lại JSON lên R2.

## Mốc thời gian Kaiwa

- Section 会話 của bài 34 có `publishTiming: true`: xuất `start/end` của **từng dòng** vào JSON trên R2. Đây là metadata của file ghi âm, không phải đáp án hay tracking người học.
- Đáp án bài tập vẫn bị bỏ khỏi JSON public. Các section khác giữ mặc định chỉ lấy timing từ database.
- `Dialogue` dùng `withLineTiming`: mốc đã xuất theo file ghi âm là dự phòng khi DB chưa có dòng timing; bản admin sửa hợp lệ được ưu tiên.
- Không hiển thị mốc bắt đầu–kết thúc cạnh từng câu trong giao diện hội thoại. Vẫn giữ dữ liệu timing và bấm dòng phải nhảy tới đúng mốc, kể cả khi chữ đang ẩn; công cụ chỉnh thời gian vẫn dùng được.
- `prepare.py --steps align` dùng mốc từ Whisper và căn lại các từ đáp ngắn ええ/はい bị nhận khác chữ để không bỏ mất đầu câu. Không ước lượng thời lượng từ độ dài văn bản.
- Sau khi sửa mốc cần chạy `--steps upload` để cập nhật JSON trên R2. Kaiwa vẫn nhảy câu khi chưa nạp SQL; SQL tiếp tục cung cấp đáp án và các chỉnh sửa timing từ server.

## UI nghe và tương thích khi migrate

- Liên kết cũ `#mon-<bài>-<mục>` mở bài nghe tương ứng ở `#hon-<bài>-m<mục>`.
- 問題1/2 **lấy từ `mondai/<bài>/lesson.json`, CD26/CD27 của bộ Honsatsu** cho bài 34, cùng `course('mondai')`, đáp án và timing của course này. Không lấy bài nghe bổ trợ Choukai Tasuku dù số bài trùng nhau.
- Trong **Giáo trình → Bài tập**, **Bài 1 (CD26)** và **Bài 2 (CD27)** là hai mục riêng trên danh sách cùng với 問題3–8. `ListeningLesson` nhận `showSections={false}` để ẩn hàng chọn lặp lại bên dưới.
- Khởi đầu bài ở `#hon-34-models`. Route cũ `overview` → `models`; `a1/a2/a3/a4` → `b1/b3/b5/b6`. Canonical hóa hash và vị trí đã nhớ, không làm mất đáp án.

## Xuất bài làm theo trang sách (bài 26–50)

- Nút **Xuất bài làm** trong Luyện tập/Bài tập đọc các ô người học đã nhập/chọn từ đúng course và section, đồng bộ tài khoản trước khi chụp dữ liệu. Không dùng đáp án đúng, kết quả chấm, `_done`, câu ví dụ hoặc dữ liệu câu đã xóa để thay bài làm. Không ghi ngược dữ liệu khi xuất.
- Phạm vi **Luyện B** gồm toàn bộ B của từng bài, giữ đúng **2 trang sách gốc**, không gồm Giao tiếp C. Khi đã làm ít nhất một câu B, vẫn giữ cả hai trang. Bài tập lấy các trang gốc có câu đã làm, kể cả 問題1/2 dùng dữ liệu course `mondai`. Nút xuất chỉ hiện khi lesson có `workbook.pages`, không hard-code số bài trong UI.
- Giữ nguyên chữ, tranh, furigana và bố cục sách. Ảnh trang gốc sạch được render với `annots=False`. Dùng `mode: overlay` cho ô, ngoặc và dòng kẻ có sẵn. Câu có nhiều chỗ trống ánh xạ từng `field` riêng. Dùng `choiceAreas` theo thứ tự lựa chọn để khoanh phương án trên trang in. Đo chiều rộng bằng font xuất thực tế. Đáp án vừa ô được điền tại chỗ. Các ô quá dài của cùng một câu dùng chung dòng trả lời sau ô cuối của câu, kèm số ô nếu câu có nhiều chỗ điền. Xuống dòng trong khung trả lời khi đáp án vượt cả chiều rộng của khung.
- `tools/honsatsu/workbook.json` chỉ lưu vị trí theo tỉ lệ trang và liên kết section/item. `prepare.py` tự gắn metadata này vào lesson JSON mỗi lần chạy; không thêm nội dung sách/đáp án vào mã nguồn. Full-page assets khai báo ở `crops.json`: bốn ảnh `workbook-page-XX.jpg` cho mỗi bài (hai trang B, hai trang 問題), cần upload cùng JSON khi xuất bản. Validate kiểm tra mọi field được ánh xạ đúng một lần, đúng course, item và phạm vi.
- Bảng chia động từ (27/31/33 問題3) ghi trực tiếp vào từng ô bảng bằng `mode: overlay` và `field` nếu có nhiều dạng. Không ghép hai dạng vào cùng một ô. Các dải tranh, sơ đồ bếp/phòng, lịch công tác dùng chung phải giữ nguyên; đặt dòng trả lời ngay sau toàn khối và ghi tiền tố số bài/số câu để phân biệt. Không cắt ngang tranh, bảng hoặc khung lịch chỉ để đặt đáp án sát chữ.
- Bài 34 xuất trang in 71/72 (B), 74/75 (問題); bài 35 xuất 79/80 và 82/83; bài 36 xuất 91/92 và 94/95. Phạm vi Luyện B mỗi bài vẫn đúng hai trang.
- Preview, PDF và PNG dùng chung ảnh đã render. PDF giữ mỗi trang sách thành một trang với kích thước linh hoạt; nhiều PNG tải trong ZIP. Tạo file ngay trên trình duyệt, không upload bài làm lên R2. Kiểm tra đủ 28 câu B vẫn ra đúng hai trang, không cắt vào chữ/furigana/tranh, không làm mất câu trả lời và không thay đổi dữ liệu người học.
- Khi phạm vi đang chọn chưa có đáp án, vẫn hiện preview các trang sách của phạm vi đó với ô trả lời trống và cho phép tải PDF/PNG. Không chặn preview bằng thông báo yêu cầu làm bài trước; số câu/ô có đáp án vẫn bằng 0.

## Các bước thực hiện

Chạy từ `hub/frontend`:

```powershell
python -X utf8 tools/honsatsu/prepare.py 34 --book "C:/Users/ptvvu/OneDrive/Máy tính/N4" --steps audio,images
python -X utf8 tools/honsatsu/prepare.py 34 --steps align,words,validate,db
```

`vocab-todo.json`: bổ sung nghĩa vào `tools/choukai/vocab-vi.json` với prefix `hon34:` nếu nghĩa riêng, rồi chạy lại words đến khi hết todo. Không ghi tay `start/end/w`. Khi sửa câu thoại, chạy align lại; cache `.words.json` giúp tránh nhận dạng lại audio không đổi.

```powershell
npm test
npm run build
npm run dev
```

Mở `/japanese/#hon-34-models`. Kiểm tra trên desktop/mobile: điều hướng, xác nhận không còn Tổng quan/例文/A, tranh gắn đúng từng câu, giấu vai, mở câu C, chấm sai/đúng, thử lại, tải lại giữ đáp án, chuyển sách giữ vị trí, hai tab nghe chia sẻ cùng đáp án. Kiểm tra JSON public không còn đáp án task và vẫn có start/end của Kaiwa; samples bài mở và nội dung giảng dạy được giữ có chủ đích.

Upload/deploy chỉ thực hiện khi thuộc yêu cầu người dùng; bản triển khai local không có nghĩa đã xuất bản. Khi cần xuất bản:

```powershell
python -X utf8 tools/honsatsu/prepare.py 34 --steps upload
```

Đẩy R2 `library/japanese/honsatsu/`, tạo SQL; nạp `honsatsu.sql` vào database và bảo đảm bộ mondai đã có trên R2/database. Giữ thời điểm admin mặc định; chỉ `--steps db --force` khi có chủ đích ghi đè. Không in khóa R2 hay thông tin đăng nhập vào log.
