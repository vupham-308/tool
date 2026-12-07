# Stirling-PDF (máy xử lý file của trang Edit file)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

[Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF) chạy ẩn trên VPS, chỉ làm **API** cho trang
`/pdf-tools/` của hub. Người dùng không bao giờ thấy giao diện gốc của Stirling:

```
Trình duyệt /pdf-tools/ ─► nginx ─► gateway (bắt đăng nhập, chỉ cho các công cụ đã chọn)
                                     └─ /pdf-tools/api/v1/** ─► bỏ /pdf-tools ─► Stirling 127.0.0.1:8050 /api/v1/**

Chạy nền (tài khoản đã xác minh) ─► gateway ─► file-transfer /api/jobs ─► http://stirling-pdf:8080/api/v1/**
                                                                          (mạng Docker dùng chung) ─► kết quả vào File của tôi
```

| | |
|---|---|
| Container | `stirling-pdf`, image `stirlingtools/stirling-pdf` (có bản ARM) |
| Cổng | `127.0.0.1:8050` (chỉ trên máy, ra ngoài phải qua gateway) |
| Mạng | Thêm mạng Docker dùng chung (`SHARED_NETWORK`, cùng mạng với `postgres`) để file-transfer gọi `http://stirling-pdf:8080` cho việc chạy nền |
| Đăng nhập của Stirling | Tắt. Gateway kiểm tra token của Hộp đồ nghề và chỉ chuyển tiếp các đường dẫn công cụ trong `RoutesConfig` |
| Bộ nhớ | `mem_limit` 2 GB (đổi bằng `STIRLING_MEM`) |
| Deploy | Tay, một lần (giống `redis/`, `postgres/`) |

## Cài trên VPS (một lần)

Chép thư mục `stirling-pdf/` lên VPS (vd. `/home/ubuntu/app/stirling-pdf`), rồi trong thư mục đó:

```bash
mkdir -p data/configs data/tessdata data/logs
# OCR tiếng Việt: image chỉ có sẵn eng, deu, fra, por, chi_sim, osd. Khi khởi động, Stirling chép các file trong
# thư mục này vào thư mục tessdata của nó (không đè file có sẵn), nên chỉ cần thêm vie
curl -fsSL -o data/tessdata/vie.traineddata https://github.com/tesseract-ocr/tessdata_fast/raw/main/vie.traineddata
# Ghim phiên bản đã thử (tham số API có thể đổi giữa các bản). Đang chạy: 3.5.0
echo 'STIRLING_TAG=3.5.0' > .env
# Mạng Docker dùng chung (mạng của container postgres, trên VPS hiện là "lumive"): file-transfer gọi Stirling qua đây
echo "SHARED_NETWORK=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' postgres | tr ' ' '\n' | grep -v _default | head -n1)" >> .env
docker compose -p stirling-pdf up -d
```

Kiểm tra (đợi khoảng 1 phút cho Java khởi động):

```bash
curl -s http://127.0.0.1:8050/api/v1/info/status          # {"status":"UP",...}
docker exec stirling-pdf ls /usr/share/tesseract-ocr/5/tessdata   # phải có vie.traineddata cạnh eng.traineddata
curl -s -o /tmp/out.pdf -F fileInput=@mot-file.pdf -F optimizeLevel=2 \
  http://127.0.0.1:8050/api/v1/misc/compress-pdf && ls -l /tmp/out.pdf
```

Xem đủ API của phiên bản đang chạy: mở SSH tunnel `ssh -N -L 8050:127.0.0.1:8050 ubuntu@<IP-VPS>` rồi vào
`http://localhost:8050/swagger-ui/index.html`.

Sau đó deploy lại **gateway** (có route `/pdf-tools/api/**`) và **hub** (có trang `/pdf-tools/`), và thêm `pdf-tools` vào
dòng `location` gửi `…/api/` sang gateway trong nginx (mẫu: [gateway/deploy/nginx-host.conf](../gateway/deploy/nginx-host.conf);
trên VPS hiện là dòng `location ~ ^/(?:(?:study-quiz|file-transfer|pdf-tools)/api/|…)` trong
`/etc/nginx/conf.d/lumive.conf`), rồi `sudo nginx -t && sudo systemctl reload nginx`. Kiểm tra:
`curl -s -o /dev/null -w '%{http_code}\n' -X POST https://kaidz.xyz/pdf-tools/api/v1/misc/compress-pdf` phải ra `401`
(tới gateway, chưa đăng nhập); `404` từ nginx là thiếu dòng trên.

## Riêng tư: file PDF đi đâu

- Trình duyệt gửi file trong một request, kết quả chỉ nằm trong tab (nút *Tải về*), không lưu trên máy chủ.
- nginx (`proxy_request_buffering off`, `proxy_buffering off`) và gateway chỉ chuyển tiếp, không ghi file. Gateway bỏ
  token và cookie trước khi gửi sang Stirling.
- Stirling ghi file tạm khi xử lý (`/tmp/stirling-pdf` trong container) và tự dọn sau đó. Kiểm tra:
  `docker exec stirling-pdf find /tmp/stirling-pdf -type f` không ra file nào.
- Không gửi gì ra ngoài: thống kê (PostHog, Scarf) và kiểm tra cập nhật tắt bằng biến môi trường trong
  `docker-compose.yml` (`settings.yml` để `null` cho các mục này). Kiểm tra kết nối ra ngoài:
  `sudo nsenter -t $(docker inspect -f '{{.State.Pid}}' stirling-pdf) -n ss -tnp | grep -v 127.0.0.1` chỉ được có
  kết nối từ gateway (172.x).
- Heap dump khi hết RAM (bản sao bộ nhớ, có thể chứa nội dung PDF): tắt bằng `JDK_JAVA_OPTIONS`, và thư mục
  `/configs/heap_dumps` nằm trên RAM (`tmpfs`), không bao giờ ghi ra đĩa. Không dùng `chmod`: script khởi động
  của Stirling đặt lại quyền. Kiểm tra: `docker logs stirling-pdf 2>&1 | grep JDK_JAVA_OPTIONS` ra dòng
  `Picked up JDK_JAVA_OPTIONS: -XX:-HeapDumpOnOutOfMemoryError`.
- `kaidz.xyz` đang bật proxy Cloudflare: HTTPS được mở tại Cloudflare rồi mới về VPS (Cloudflare không lưu file).

## Công cụ đang mở

Danh sách phải khớp ở hai nơi: `PDF_TOOLS` trong
[gateway RoutesConfig.java](../gateway/src/main/java/com/kai/gateway/config/RoutesConfig.java) (đường dẫn được chuyển tiếp)
và [hub/frontend/src/pdf-tools/tools.js](../hub/frontend/src/pdf-tools/tools.js) (giao diện từng công cụ).

| Công cụ | API Stirling |
|---|---|
| Nén PDF | `misc/compress-pdf` |
| PDF → ảnh | `convert/pdf/img` |
| Ảnh → PDF | `convert/img/pdf` |
| Đặt mật khẩu | `security/add-password` |
| Gỡ mật khẩu | `security/remove-password` |
| Đóng dấu chữ | `security/add-watermark` |
| Nhận dạng chữ (OCR) | `misc/ocr-pdf` |
| PDF sang Word | `convert/pdf/word` (docx, odt) |
| PDF sang Excel | `convert/pdf/xlsx`, `convert/pdf/csv` (204 khi không có bảng) |
| PDF sang PowerPoint | `convert/pdf/presentation` (pptx, odp) |
| PDF sang văn bản | `convert/pdf/text` (txt), `convert/pdf/markdown`, `convert/pdf/html` (zip), `convert/pdf/xml` |
| PDF sang PDF/A | `convert/pdf/pdfa` |
| PDF sang ebook | `convert/pdf/epub` (EPUB, AZW3; cần Calibre trong image) |
| Office sang PDF | `convert/file/pdf` (LibreOffice) |
| HTML, Markdown sang PDF | `convert/html/pdf`, `convert/markdown/pdf` (chọn theo đuôi file) |
| Email sang PDF | `convert/eml/pdf` (.eml, .msg) |
| Ebook sang PDF | `convert/ebook/pdf` (cần Calibre) |
| SVG sang PDF | `convert/svg/pdf` |
| Tự xoay trang cho thẳng | `misc/auto-rotate-pdf` (chữ trong trang, rồi Tesseract OSD) |
| Sửa mục lục | `general/edit-table-of-contents` (`bookmarkData` JSON; mục lục cũ đọc ngay trên trình duyệt) |
| Đặt mật khẩu (thêm quyền: chặn in, chép…) | `security/add-password` (`ownerPassword` + các cờ `prevent*`) |
| Tự bôi đen | `security/auto-redact` (luôn gửi `useRegex=true`: chữ gõ vào được escape, các loại email/SĐT/CCCD là regex) |
| Làm sạch file | `security/sanitize-pdf` |
| Ký số | `security/cert-sign` (chỉ P12/PFX và PEM, chứng thư người dùng tải lên) |
| Gỡ chữ ký số, Kiểm tra chữ ký số | `security/remove-cert-sign`, `security/validate-signature` (JSON) |
| Thông tin file | `security/get-info-on-pdf` (JSON) |
| Sửa thông tin file | `misc/update-metadata` (giá trị cũ đọc trên trình duyệt) |
| Làm phẳng, Sửa file lỗi, Giải nén PDF | `misc/flatten`, `misc/repair` (Ghostscript/qpdf nếu có), `misc/decompress-pdf` |
| Lấy ảnh, Tách ảnh scan, Xoá ảnh | `misc/extract-images` (ZIP), `misc/extract-image-scans`, `general/remove-image-pdf` |
| Đổi màu, Giả lập bản scan | `misc/replace-invert-pdf`, `misc/scanner-effect` |
| Đính kèm file, Lấy file đính kèm | `misc/add-attachments`, `misc/extract-attachments` (ZIP) |
| Xem JavaScript trong file | `misc/show-javascript` (file .js) |

Gộp, tách, xoá, xoay, cắt lề trang không dùng Stirling: trang **Sửa PDF** làm ngay trên trình duyệt (pdf.js + pdf-lib, file
không gửi lên máy chủ), xem [EditPdf.jsx](../hub/frontend/src/pdf-tools/EditPdf.jsx). Nhóm **Trang và bố cục** (đánh số
trang, khung viết đáp án, nhiều trang trên một tờ, đổi khổ, in sách, cắt trang và in poster, trang dài, chồng 2 PDF) và **Con dấu, mã QR**
(nhóm Bảo mật, để kéo thả nhiều vị trí) cũng vậy:
[pdfOps.js](../hub/frontend/src/pdf-tools/pdfOps.js).

Thêm công cụ: thêm đường dẫn vào cả hai nơi trên, kiểm tra tham số trong Swagger. Chuyển Office ↔ PDF cần
LibreOffice (image đang chạy có `/usr/bin/soffice`). Kiểm tra Calibre cho ebook: `docker exec stirling-pdf which ebook-convert`.

## Nâng cấp

Đổi `STIRLING_TAG` trong `.env` rồi `docker compose -p stirling-pdf pull && docker compose -p stirling-pdf up -d`. Trước
khi nâng cấp hãy thử lại từng công cụ: Stirling đôi khi đổi tên tham số giữa các phiên bản.
