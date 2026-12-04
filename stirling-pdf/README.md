# Stirling-PDF (máy xử lý PDF của trang Công cụ PDF)

> Thuộc bộ **Hộp đồ nghề** — kiến trúc chung, thứ tự cài đặt, secrets: [README gốc](../README.md)

[Stirling-PDF](https://github.com/Stirling-Tools/Stirling-PDF) chạy ẩn trên VPS, chỉ làm **API** cho trang
`/pdf-tools/` của hub. Người dùng không bao giờ thấy giao diện gốc của Stirling:

```
Trình duyệt /pdf-tools/ ─► nginx ─► gateway (bắt đăng nhập, chỉ cho các công cụ đã chọn)
                                     └─ /pdf-tools/api/v1/** ─► bỏ /pdf-tools ─► Stirling 127.0.0.1:8050 /api/v1/**
```

| | |
|---|---|
| Container | `stirling-pdf`, image `stirlingtools/stirling-pdf` (có bản ARM) |
| Cổng | `127.0.0.1:8050` (chỉ trên máy, ra ngoài phải qua gateway) |
| Đăng nhập của Stirling | Tắt. Gateway kiểm tra token của Hộp đồ nghề và chỉ chuyển tiếp các đường dẫn công cụ trong `RoutesConfig` |
| Bộ nhớ | `mem_limit` 2 GB (đổi bằng `STIRLING_MEM`) |
| Deploy | Tay, một lần (giống `redis/`, `postgres/`) |

## Cài trên VPS (một lần)

Chép thư mục `stirling-pdf/` lên VPS (vd. `/home/ubuntu/app/stirling-pdf`), rồi trong thư mục đó:

```bash
mkdir -p data/configs data/tessdata data/logs
# Dữ liệu OCR (thư mục này thay thư mục có sẵn trong image, nên tải cả tiếng Anh)
for l in vie eng osd; do
  curl -fsSL -o data/tessdata/$l.traineddata https://github.com/tesseract-ocr/tessdata_fast/raw/main/$l.traineddata
done
# Nên ghim phiên bản (xem tag mới nhất trên Docker Hub stirlingtools/stirling-pdf)
echo 'STIRLING_TAG=latest' > .env
docker compose -p stirling-pdf up -d
```

Kiểm tra (đợi khoảng 1 phút cho Java khởi động):

```bash
curl -s http://127.0.0.1:8050/api/v1/info/status          # {"status":"UP",...}
curl -s -o /tmp/out.pdf -F fileInput=@mot-file.pdf -F optimizeLevel=2 \
  http://127.0.0.1:8050/api/v1/misc/compress-pdf && ls -l /tmp/out.pdf
```

Xem đủ API của phiên bản đang chạy: mở SSH tunnel `ssh -N -L 8050:127.0.0.1:8050 ubuntu@<IP-VPS>` rồi vào
`http://localhost:8050/swagger-ui/index.html`.

Sau đó deploy lại **gateway** (có route `/pdf-tools/api/**`) và **hub** (có trang `/pdf-tools/`), và thêm `pdf-tools` vào
dòng `location ~ ^/(answer-sheet|study-quiz|file-transfer|pdf-tools)/api/` trong nginx (xem
[gateway/deploy/nginx-host.conf](../gateway/deploy/nginx-host.conf)), rồi `sudo nginx -t && sudo systemctl reload nginx`.

## Công cụ đang mở

Danh sách phải khớp ở hai nơi: `PDF_TOOLS` trong
[gateway RoutesConfig.java](../gateway/src/main/java/com/kai/gateway/config/RoutesConfig.java) (đường dẫn được chuyển tiếp)
và [hub/frontend/src/pdf-tools/tools.js](../hub/frontend/src/pdf-tools/tools.js) (giao diện từng công cụ).

| Công cụ | API Stirling |
|---|---|
| Gộp PDF | `general/merge-pdfs` |
| Tách PDF | `general/split-pages` |
| Xoá trang | `general/remove-pages` |
| Xoay trang | `general/rotate-pdf` |
| Nén PDF | `misc/compress-pdf` |
| PDF → ảnh | `convert/pdf/img` |
| Ảnh → PDF | `convert/img/pdf` |
| Đặt mật khẩu | `security/add-password` |
| Gỡ mật khẩu | `security/remove-password` |
| Đóng dấu chữ | `security/add-watermark` |
| Nhận dạng chữ (OCR) | `misc/ocr-pdf` |

Thêm công cụ: thêm đường dẫn vào cả hai nơi trên, kiểm tra tham số trong Swagger. Chuyển Word/Excel ↔ PDF cần
LibreOffice: dùng image `-fat` (nặng hơn nhiều).

## Nâng cấp

Đổi `STIRLING_TAG` trong `.env` rồi `docker compose -p stirling-pdf pull && docker compose -p stirling-pdf up -d`. Trước
khi nâng cấp hãy thử lại từng công cụ: Stirling đôi khi đổi tên tham số giữa các phiên bản.
