// The PDF tools shown on /pdf-tools/. Each one is a Stirling-PDF endpoint (POST multipart, file field "fileInput"),
// called as api/v1/<path> -> gateway /pdf-tools/api/v1/<path> -> Stirling /api/v1/<path>.
// Keep `path` in sync with PDF_TOOLS in gateway RoutesConfig.java (other paths get 404 at the gateway).
//
//   accept   'pdf' | 'image'          which files the picker takes
//   together true: every file goes in ONE request (merge, images -> PDF); otherwise one request per file
//   min      minimum number of files (together only)
//   fixed    parameters always sent
//   fields   options shown to the user: { key, label, type: 'text'|'password'|'select'|'range'|'checks', ... }
//   suffix   added to the output file name when the server does not give one

export const TOOLS = [
  {
    id: 'merge', group: 'Sắp xếp', name: 'Gộp PDF', icon: 'merge',
    desc: 'Ghép nhiều file PDF thành một, theo thứ tự bạn sắp.',
    path: 'general/merge-pdfs', accept: 'pdf', together: true, min: 2, suffix: 'gop',
    fixed: { sortType: 'orderProvided', removeCertSign: 'false', generateToc: 'false' },
    fields: [],
  },
  {
    // Done in the browser (EditPdf.jsx, pdf.js + pdf-lib): no Stirling endpoint, no sign-in needed
    id: 'edit', group: 'Sắp xếp', name: 'Sửa PDF', icon: 'edit', local: true,
    desc: 'Xem từng trang, xoá, xoay, gộp thêm file khác rồi lưu thành file mới.',
    accept: 'pdf', fields: [],
  },
  {
    id: 'split', group: 'Sắp xếp', name: 'Tách PDF', icon: 'split',
    desc: 'Cắt một file thành nhiều file nhỏ sau các trang bạn chọn. Kết quả là file ZIP.',
    path: 'general/split-pages', accept: 'pdf', suffix: 'tach',
    fields: [
      { key: 'pageNumbers', label: 'Tách sau trang', type: 'text', required: true, placeholder: 'vd: 3,7',
        hint: '“3,7” cho ra 3 file: trang 1–3, 4–7, 8 đến hết. “all” tách từng trang.' },
    ],
  },
  {
    id: 'remove', group: 'Sắp xếp', name: 'Xoá trang', icon: 'remove',
    desc: 'Bỏ những trang không cần khỏi file PDF.',
    path: 'general/remove-pages', accept: 'pdf', suffix: 'da_xoa_trang',
    fields: [
      { key: 'pageNumbers', label: 'Trang cần xoá', type: 'text', required: true, placeholder: 'vd: 2,5-7',
        hint: 'Số trang cách nhau bằng dấu phẩy, khoảng trang dùng dấu gạch: 1,4-6.' },
    ],
  },
  {
    id: 'rotate', group: 'Sắp xếp', name: 'Xoay trang', icon: 'rotate',
    desc: 'Xoay mọi trang của file theo chiều kim đồng hồ.',
    path: 'general/rotate-pdf', accept: 'pdf', suffix: 'da_xoay',
    fields: [
      { key: 'angle', label: 'Góc xoay', type: 'select', value: '90',
        options: [['90', '90° sang phải'], ['180', '180° lộn ngược'], ['270', '90° sang trái']] },
    ],
  },
  {
    id: 'compress', group: 'Tối ưu', name: 'Nén PDF', icon: 'compress',
    desc: 'Giảm dung lượng file để gửi qua mạng cho nhanh.',
    path: 'misc/compress-pdf', accept: 'pdf', suffix: 'da_nen',
    fields: [
      { key: 'optimizeLevel', label: 'Mức nén', type: 'select', value: '4',
        options: [['2', 'Nhẹ: giữ nguyên chất lượng'], ['4', 'Vừa: ảnh hơi giảm nét'], ['7', 'Mạnh: file nhỏ nhất, ảnh mờ hơn']] },
    ],
  },
  {
    id: 'ocr', group: 'Tối ưu', name: 'Nhận dạng chữ (OCR)', icon: 'ocr',
    desc: 'Biến PDF scan thành PDF tìm kiếm và chép chữ được.',
    path: 'misc/ocr-pdf', accept: 'pdf', suffix: 'ocr',
    fixed: { ocrType: 'skip-text', ocrRenderType: 'hocr', sidecar: 'false', deskew: 'false', clean: 'false',
      cleanFinal: 'false', removeImagesAfter: 'false' },
    fields: [
      { key: 'languages', label: 'Ngôn ngữ trong file', type: 'checks', value: ['vie', 'eng'], required: true,
        options: [['vie', 'Tiếng Việt'], ['eng', 'Tiếng Anh']] },
    ],
    slow: true,
  },
  {
    id: 'pdf2img', group: 'Chuyển đổi', name: 'PDF sang ảnh', icon: 'image',
    desc: 'Mỗi trang thành một ảnh. Kết quả là file ZIP.',
    path: 'convert/pdf/img', accept: 'pdf', suffix: 'anh',
    fixed: { singleOrMultiple: 'multiple', colorType: 'color' },
    fields: [
      { key: 'imageFormat', label: 'Định dạng', type: 'select', value: 'png', options: [['png', 'PNG (nét)'], ['jpg', 'JPG (nhẹ)']] },
      { key: 'dpi', label: 'Độ phân giải', type: 'select', value: '150',
        options: [['100', '100 dpi: xem trên màn hình'], ['150', '150 dpi: vừa'], ['300', '300 dpi: để in']] },
    ],
  },
  {
    id: 'img2pdf', group: 'Chuyển đổi', name: 'Ảnh sang PDF', icon: 'topdf',
    desc: 'Gom nhiều ảnh (JPG, PNG…) thành một file PDF, mỗi ảnh một trang.',
    path: 'convert/img/pdf', accept: 'image', together: true, min: 1, suffix: 'tu_anh',
    fixed: { colorType: 'color', autoRotate: 'false' },
    fields: [
      { key: 'fitOption', label: 'Khổ trang', type: 'select', value: 'fitDocumentToImage',
        options: [['fitDocumentToImage', 'Bằng khổ ảnh'], ['maintainAspectRatio', 'Khổ A4, giữ tỉ lệ ảnh'], ['fillPage', 'Khổ A4, kéo ảnh kín trang']] },
    ],
  },
  {
    id: 'protect', group: 'Bảo mật', name: 'Đặt mật khẩu', icon: 'lock',
    desc: 'Khoá file PDF: phải nhập mật khẩu mới mở được.',
    path: 'security/add-password', accept: 'pdf', suffix: 'co_mat_khau',
    fixed: { keyLength: '256' },
    fields: [
      { key: 'password', label: 'Mật khẩu mở file', type: 'password', required: true, autocomplete: 'new-password' },
    ],
  },
  {
    id: 'unlock', group: 'Bảo mật', name: 'Gỡ mật khẩu', icon: 'unlock',
    desc: 'Bỏ mật khẩu của file PDF bạn đã biết mật khẩu.',
    path: 'security/remove-password', accept: 'pdf', suffix: 'bo_mat_khau',
    failHint: 'Kiểm tra lại mật khẩu.',
    fields: [
      { key: 'password', label: 'Mật khẩu hiện tại', type: 'password', required: true, autocomplete: 'off' },
    ],
  },
  {
    id: 'watermark', group: 'Bảo mật', name: 'Đóng dấu chữ', icon: 'stamp',
    desc: 'In chìm một dòng chữ lên mọi trang (vd: tên bạn, “Bản nháp”).',
    path: 'security/add-watermark', accept: 'pdf', suffix: 'dong_dau',
    fixed: { watermarkType: 'text', alphabet: 'roman', widthSpacer: '50', heightSpacer: '50', customColor: '#9AA2C2',
      convertPDFToImage: 'false' },
    fields: [
      { key: 'watermarkText', label: 'Chữ đóng dấu', type: 'text', required: true, placeholder: 'vd: Bản nháp' },
      { key: 'fontSize', label: 'Cỡ chữ', type: 'range', value: 30, min: 12, max: 80, step: 2, unit: 'pt' },
      { key: 'rotation', label: 'Góc nghiêng', type: 'range', value: 45, min: 0, max: 90, step: 5, unit: '°' },
      { key: 'opacity', label: 'Độ đậm', type: 'range', value: 30, min: 10, max: 90, step: 5, unit: '%', send: (v) => String(v / 100) },
    ],
  },
];

export const GROUPS = [...new Set(TOOLS.map((t) => t.group))];

export const ACCEPT = {
  pdf: { attr: 'application/pdf,.pdf', test: (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf', word: 'file PDF' },
  image: { attr: 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff', test: (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i.test(f.name), word: 'ảnh' },
};

/** Default option values of a tool. */
export const defaults = (tool) => Object.fromEntries(tool.fields.map((f) => [f.key, f.value ?? (f.type === 'checks' ? [] : '')]));
