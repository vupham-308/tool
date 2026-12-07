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

/**
 * Preview of Stirling's text watermark (security/add-watermark): the text tiled over the page from the bottom-left
 * corner, every tile turned by `rotation`, spaced by widthSpacer/heightSpacer (pt). Close to the real output, not exact
 * (Stirling uses its own font).
 */
function watermarkPaint(v) {
  const text = v.watermarkText.trim();
  const fs = v.fontSize;
  const rad = (v.rotation * Math.PI) / 180;
  return (ctx, k, w, h) => {
    ctx.font = `${fs * k}px "Noto Sans", Arial, sans-serif`;
    ctx.fillStyle = '#9AA2C2';
    ctx.globalAlpha = v.opacity / 100;
    ctx.textBaseline = 'alphabetic';
    const tw = ctx.measureText(text).width / k;
    const W = 50 + tw;
    const H = 50 + fs;
    const rows = Math.floor(h / H + 1);
    const cols = Math.floor(w / W + 1);
    for (let i = 0; i <= rows; i++) {
      for (let j = 0; j <= cols; j++) {
        ctx.save();
        ctx.translate(j * W * k, (h - i * H) * k);
        ctx.rotate(-rad);
        ctx.fillText(text, 0, 0);
        ctx.restore();
      }
    }
  };
}

export const TOOLS = [
  {
    // Done in the browser (EditPdf.jsx, pdf.js + pdf-lib): no Stirling endpoint, no sign-in needed.
    // Covers merging (add more files), splitting (save the ticked pages), deleting and rotating pages
    id: 'edit', group: 'Chỉnh sửa', name: 'Sửa PDF', icon: 'edit', local: true,
    desc: 'Xem từng trang, xoá, xoay, gộp thêm file khác rồi lưu thành file mới.',
    accept: 'pdf', fields: [],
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
    id: 'pdf2img', group: 'Từ PDF', name: 'PDF sang ảnh', icon: 'image',
    desc: 'Mỗi trang thành một ảnh. Kết quả là file ZIP.',
    path: 'convert/pdf/img', accept: 'pdf', suffix: 'anh',
    // tick pages -> pageNumbers "1,3,5" (only those pages); download icon on each page = that page as an image,
    // made in the browser at the chosen format/dpi (not GIF)
    pagePick: 'pageNumbers', pageDownload: true,
    fixed: { singleOrMultiple: 'multiple', colorType: 'color' },
    fields: [
      { key: 'imageFormat', label: 'Định dạng', type: 'segment', value: 'png',
        options: [['png', 'PNG', 'Nét, không mất chất lượng, file nặng'], ['jpg', 'JPG', 'Nhẹ, ảnh hơi mất chi tiết'],
          ['webp', 'WebP', 'Nhẹ hơn JPG, nét hơn; ảnh cũ có thể không mở được'], ['gif', 'GIF', 'Ít màu (256), hợp với trang chỉ có chữ']] },
      // 600 needs SYSTEM_MAXDPI=600 on Stirling (stirling-pdf/docker-compose.yml): its default limit is 500
      { key: 'dpi', label: 'Độ phân giải', type: 'range', value: 600, min: 100, max: 600, step: 50, unit: ' dpi',
        note: (v) => (v <= 150 ? 'Xem trên màn hình' : v < 300 ? 'Vừa đủ đọc, file nhẹ' : v < 600 ? 'Đủ nét để in' : 'Nét nhất, phóng to chi tiết nhỏ, file rất nặng') },
    ],
  },
  {
    id: 'pdf2word', group: 'Từ PDF', name: 'PDF sang Word', icon: 'word',
    desc: 'Chuyển PDF thành file Word sửa được. Bố cục phức tạp có thể lệch đôi chút.',
    path: 'convert/pdf/word', accept: 'pdf', suffix: 'word', slow: true,
    fields: [
      { key: 'outputFormat', label: 'Định dạng', type: 'segment', value: 'docx',
        options: [['docx', 'DOCX', 'Microsoft Word'], ['odt', 'ODT', 'LibreOffice, Google Docs']] },
    ],
  },
  {
    id: 'pdf2sheet', group: 'Từ PDF', name: 'PDF sang Excel', icon: 'sheet',
    desc: 'Lấy các bảng trong PDF ra file Excel hoặc CSV. Tick trang để chỉ lấy bảng ở các trang đó.',
    path: (v) => (v.format === 'csv' ? 'convert/pdf/csv' : 'convert/pdf/xlsx'), accept: 'pdf', suffix: 'bang',
    pagePick: 'pageNumbers',
    emptyHint: 'Không tìm thấy bảng nào trong file (hoặc trong các trang đã chọn).',
    fields: [
      { key: 'format', label: 'Định dạng', type: 'segment', value: 'xlsx', omit: true,
        options: [['xlsx', 'Excel', 'Mỗi bảng một sheet'], ['csv', 'CSV', 'Nhiều bảng thì ra file ZIP, mỗi bảng một file CSV']] },
    ],
  },
  {
    id: 'pdf2ppt', group: 'Từ PDF', name: 'PDF sang PowerPoint', icon: 'slides',
    desc: 'Mỗi trang PDF thành một slide.',
    path: 'convert/pdf/presentation', accept: 'pdf', suffix: 'slide', slow: true,
    fields: [
      { key: 'outputFormat', label: 'Định dạng', type: 'segment', value: 'pptx',
        options: [['pptx', 'PPTX', 'Microsoft PowerPoint'], ['odp', 'ODP', 'LibreOffice Impress']] },
    ],
  },
  {
    id: 'pdf2text', group: 'Từ PDF', name: 'PDF sang văn bản', icon: 'text',
    desc: 'Lấy chữ trong PDF ra file văn bản. PDF scan cần chạy Nhận dạng chữ (OCR) trước.',
    path: (v) => ({ txt: 'convert/pdf/text', md: 'convert/pdf/markdown', html: 'convert/pdf/html', xml: 'convert/pdf/xml' })[v.format],
    fixed: (v) => (v.format === 'txt' ? { outputFormat: 'txt' } : {}),
    accept: 'pdf', suffix: 'chu',
    fields: [
      { key: 'format', label: 'Định dạng', type: 'segment', value: 'txt', omit: true,
        options: [['txt', 'TXT', 'Chỉ có chữ, không định dạng'], ['md', 'Markdown', 'Giữ tiêu đề, danh sách, bảng'],
          ['html', 'HTML', 'Trang web, kết quả là file ZIP'], ['xml', 'XML', 'Cho phần mềm khác đọc']] },
    ],
  },
  {
    id: 'pdf2pdfa', group: 'Từ PDF', name: 'PDF sang PDF/A', icon: 'archive',
    desc: 'Chuẩn PDF lưu trữ lâu dài, hay được yêu cầu khi nộp hồ sơ điện tử.',
    path: 'convert/pdf/pdfa', accept: 'pdf', suffix: 'pdfa', slow: true,
    fixed: { strict: 'false' },
    fields: [
      { key: 'outputFormat', label: 'Chuẩn', type: 'segment', value: 'pdfa-2b',
        options: [['pdfa-1', 'PDF/A-1b', 'Cũ nhất, nơi nhận yêu cầu riêng mới chọn'], ['pdfa-2b', 'PDF/A-2b', 'Phổ biến nhất'],
          ['pdfa-3b', 'PDF/A-3b', 'Cho phép đính kèm file khác trong PDF']] },
    ],
  },
  {
    id: 'pdf2ebook', group: 'Từ PDF', name: 'PDF sang ebook', icon: 'book',
    desc: 'Đọc PDF trên điện thoại, Kindle: chữ tự xuống dòng theo màn hình.',
    path: 'convert/pdf/epub', accept: 'pdf', suffix: 'ebook', slow: true,
    fixed: { detectChapters: 'true' },
    fields: [
      { key: 'outputFormat', label: 'Định dạng', type: 'segment', value: 'EPUB',
        options: [['EPUB', 'EPUB', 'Điện thoại, máy tính bảng, Kindle đời mới'], ['AZW3', 'AZW3', 'Kindle']] },
      { key: 'targetDevice', label: 'Đọc trên', type: 'segment', value: 'TABLET_PHONE_IMAGES',
        options: [['TABLET_PHONE_IMAGES', 'Điện thoại', 'Giữ ảnh, màn hình màu'], ['KINDLE_EINK_TEXT', 'Máy đọc sách', 'Ưu tiên chữ, màn hình e-ink']] },
    ],
  },
  {
    id: 'img2pdf', group: 'Sang PDF', name: 'Ảnh sang PDF', icon: 'topdf',
    desc: 'Gom nhiều ảnh (JPG, PNG…) thành một file PDF, mỗi ảnh một trang.',
    path: 'convert/img/pdf', accept: 'image', together: true, min: 1, suffix: 'tu_anh',
    imagePreview: 'fitOption', // ImagePreview.jsx: the PDF pages these images will become, for the chosen page size
    fixed: { colorType: 'color', autoRotate: 'false' },
    fields: [
      { key: 'fitOption', label: 'Khổ trang', type: 'select', value: 'fitDocumentToImage',
        options: [['fitDocumentToImage', 'Bằng khổ ảnh'], ['maintainAspectRatio', 'Khổ A4, giữ tỉ lệ ảnh'], ['fillPage', 'Khổ A4, kéo ảnh kín trang']] },
    ],
  },
  {
    id: 'office2pdf', group: 'Sang PDF', name: 'Office sang PDF', icon: 'word',
    desc: 'Word, Excel, PowerPoint, OpenDocument, RTF, CSV, TXT thành PDF. Mỗi file một PDF.',
    path: 'convert/file/pdf', accept: 'office', suffix: 'pdf', slow: true,
    fields: [],
  },
  {
    // HTML -> PDF and Markdown -> PDF: the endpoint follows the file (.md or .html)
    id: 'web2pdf', group: 'Sang PDF', name: 'HTML, Markdown sang PDF', icon: 'code',
    desc: 'Trang HTML hoặc file Markdown (.md) thành PDF. Ảnh trong trang nên nằm trong file ZIP cùng trang.',
    path: (v, f) => (/\.(md|markdown)$/i.test(f.name) ? 'convert/markdown/pdf' : 'convert/html/pdf'),
    fixed: (v, f) => (/\.(md|markdown)$/i.test(f.name) ? {} : { zoom: '1' }),
    accept: 'web', suffix: 'pdf', fields: [],
  },
  {
    id: 'eml2pdf', group: 'Sang PDF', name: 'Email sang PDF', icon: 'mail',
    desc: 'File email (.eml của Gmail, Thunderbird; .msg của Outlook) thành PDF để lưu, in.',
    path: 'convert/eml/pdf', accept: 'email', suffix: 'pdf',
    fixed: { maxAttachmentSizeMB: '10', downloadHtml: 'false', includeAllRecipients: 'true' },
    fields: [
      { key: 'includeAttachments', label: 'Kèm file đính kèm (tối đa 10 MB mỗi file)', type: 'toggle', value: 'false' },
    ],
  },
  {
    id: 'ebook2pdf', group: 'Sang PDF', name: 'Ebook sang PDF', icon: 'book',
    desc: 'EPUB, MOBI, AZW3, FB2 thành PDF để in hoặc đọc trên máy tính.',
    path: 'convert/ebook/pdf', accept: 'ebook', suffix: 'pdf', slow: true,
    fixed: { optimizeForEbook: 'false' },
    fields: [
      { key: 'includeTableOfContents', label: 'Thêm mục lục', type: 'toggle', value: 'true' },
      { key: 'includePageNumbers', label: 'Đánh số trang', type: 'toggle', value: 'true' },
    ],
  },
  {
    id: 'svg2pdf', group: 'Sang PDF', name: 'SVG sang PDF', icon: 'vector',
    desc: 'Hình vẽ SVG (logo, biểu đồ) thành PDF, giữ nét khi phóng to.',
    path: 'convert/svg/pdf', accept: 'svg', together: true, min: 1, suffix: 'tu_svg',
    fields: [
      { key: 'combineIntoSinglePdf', label: 'Gộp tất cả vào một file PDF', type: 'toggle', value: 'true',
        hint: 'Không gộp: mỗi SVG một PDF, kết quả là file ZIP.' },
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
    paint: (v) => (v.watermarkText.trim() ? watermarkPaint(v) : null), // live preview drawn on the page thumbnails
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
// Icon of each group header in the tool list
export const GROUP_ICON = { 'Chỉnh sửa': 'edit', 'Tối ưu': 'sliders', 'Từ PDF': 'export', 'Sang PDF': 'import', 'Bảo mật': 'shield' };

export const ACCEPT = {
  pdf: { attr: 'application/pdf,.pdf', test: (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf', word: 'file PDF' },
  office: { attr: '.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.csv,.txt',
    test: (f) => /\.(docx?|xlsx?|pptx?|od[tsp]|rtf|csv|txt)$/i.test(f.name), word: 'file Office' },
  web: { attr: '.html,.md,.markdown,.zip', test: (f) => /\.(html|md|markdown|zip)$/i.test(f.name), word: 'file HTML, Markdown hoặc ZIP' },
  email: { attr: '.eml,.msg', test: (f) => /\.(eml|msg)$/i.test(f.name), word: 'file email' },
  ebook: { attr: '.epub,.mobi,.azw3,.fb2', test: (f) => /\.(epub|mobi|azw3|fb2)$/i.test(f.name), word: 'file ebook' },
  svg: { attr: '.svg,image/svg+xml', test: (f) => /\.svg$/i.test(f.name), word: 'file SVG' },
  image: { attr: 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff', test: (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i.test(f.name), word: 'ảnh' },
};

/** Default option values of a tool. */
export const defaults = (tool) => Object.fromEntries(tool.fields.map((f) => [f.key, f.value ?? (f.type === 'checks' ? [] : '')]));
