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

import { colorsPaint, redactPaint, scannerPaint, watermarkPaint } from './previews.js';

// ---------- helpers of the Bảo mật / Tiện ích tools ----------

// "Tự bôi đen": kinds of personal data, as patterns (Java regex, the server's)
const REDACT = {
  email: ['Email', '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}'],
  phone: ['Số điện thoại', '(?:\\+84|\\b0)(?:[ .-]?\\d){9,10}\\b'],
  id: ['Số CCCD, CMND', '\\b(?:\\d{12}|\\d{9})\\b'],
  card: ['Số thẻ ngân hàng', '\\b(?:\\d[ -]?){15}\\d\\b'],
  url: ['Link web', 'https?://\\S+'],
};
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Typed words (escaped, one per line) + the ticked kinds, one pattern per line. */
function redactList(v) {
  const words = (v.words || '').split('\n').map((s) => s.trim()).filter(Boolean).map(escapeRe);
  return [...words, ...(v.kinds || []).map((k) => REDACT[k][1])].join('\n');
}
const hexToInt = (h) => String(parseInt(h.replace('#', ''), 16));
const keepInfo = (v) => v.deleteAll !== 'true';
/** "Sửa thông tin file": the current title, author… of the file (read in the browser) */
async function readInfo(file) {
  const { openPdf } = await import('./PagePreview.jsx');
  const { doc, destroy } = await openPdf(file);
  try {
    const { info } = await doc.getMetadata();
    return { title: info?.Title || '', author: info?.Author || '', subject: info?.Subject || '', keywords: info?.Keywords || '',
      creator: info?.Creator || '', producer: info?.Producer || '' };
  } finally { destroy(); }
}

export const TOOLS = [
  {
    // Done in the browser (EditPdf.jsx, pdf.js + pdf-lib): no Stirling endpoint, no sign-in needed.
    // Covers merging (add more files), splitting (save the ticked pages), deleting and rotating pages
    id: 'edit', group: 'Chỉnh sửa', name: 'Sửa PDF', icon: 'edit', editor: true,
    desc: 'Xem từng trang, xoá, xoay, cắt lề, tách, gộp thêm file khác rồi lưu thành file mới.',
    accept: 'pdf', fields: [],
  },

  // "Trang và bố cục": `run` = op of pdfOps.js, done in the browser (no server, no sign-in). The result is shown
  // under the options while they change (first file)
  {
    id: 'pagenum', group: 'Trang và bố cục', name: 'Đánh số trang', icon: 'hash', run: 'pagenum',
    desc: 'Thêm số trang vào góc hoặc giữa lề. Tick trang để chỉ đánh số các trang đó.',
    accept: 'pdf', suffix: 'so_trang', pagePick: 'pages',
    check: (v) => (v.format.includes('{currentPage}') || v.format.includes('{totalPage}') ? null : 'biến {currentPage} hoặc {totalPage} trong mẫu'),
    fields: [
      { key: 'pos', label: 'Vị trí', type: 'place', value: 'bc',
        text: (v, n, total) => v.format.replaceAll('{currentPage}', String(n + (Number(v.start) || 1) - 1))
          .replaceAll('{totalPage}', String(total + (Number(v.start) || 1) - 1)),
        options: [['bl', 'Dưới trái'], ['bc', 'Dưới giữa'], ['br', 'Dưới phải'], ['tl', 'Trên trái'], ['tc', 'Trên giữa'], ['tr', 'Trên phải']] },
      { key: 'format', label: 'Mẫu số trang', type: 'pattern', value: '{currentPage}/{totalPage}', placeholder: 'vd: Trang {currentPage}/{totalPage}',
        tokens: [['{currentPage}', 'Số trang'], ['{totalPage}', 'Tổng số trang']],
        sample: (t) => t.replaceAll('{currentPage}', '3').replaceAll('{totalPage}', '12') },
      { key: 'font', label: 'Font chữ', type: 'font', value: 'roboto' },
      { key: 'bold', label: 'Chữ đậm', type: 'toggle', value: 'false' },
      { key: 'start', label: 'Trang đầu mang số', type: 'number', value: '1', min: 0 },
      { key: 'size', label: 'Cỡ chữ', type: 'range', value: 11, min: 8, max: 24, step: 1, unit: ' pt' },
      { key: 'skipFirst', label: 'Không đánh số trang đầu (trang bìa)', type: 'toggle', value: 'false' },
    ],
  },
  {
    id: 'answer', group: 'Trang và bố cục', name: 'Khung viết đáp án', icon: 'answer', run: 'answer',
    desc: 'Thêm khung kẻ dòng bên phải mỗi trang (trang rộng gấp 1,5) để viết đáp án. Tick trang để chỉ thêm vào các trang đó.',
    accept: 'pdf', suffix: 'co_cho_viet', pagePick: 'pages',
    fields: [
      { key: 'gap', label: 'Khoảng cách dòng', type: 'range', value: 9.5, min: 6, max: 14, step: 0.5, unit: ' mm' },
      { key: 'margin', label: 'Lề trên, dưới, phải', type: 'range', value: 15, min: 5, max: 30, step: 1, unit: ' mm' },
      { key: 'inset', label: 'Cách đường phân cách', type: 'range', value: 8, min: 0, max: 20, step: 1, unit: ' mm' },
    ],
  },
  {
    id: 'nup', group: 'Trang và bố cục', name: 'Nhiều trang trên một tờ', icon: 'grid', run: 'nup',
    desc: 'Thu nhỏ rồi xếp nhiều trang lên một tờ để in tiết kiệm giấy.',
    accept: 'pdf', suffix: 'nhieu_trang',
    fields: [
      { key: 'per', label: 'Số trang mỗi tờ', type: 'segment', value: '4',
        options: [['2', '2'], ['4', '4'], ['6', '6'], ['9', '9'], ['16', '16']] },
      { key: 'sheet', label: 'Khổ giấy', type: 'segment', value: 'A4', options: [['A4', 'A4'], ['A3', 'A3']] },
      { key: 'orient', label: 'Hướng tờ sau khi gộp', type: 'segment', value: 'landscape',
        options: [['portrait', 'Dọc'], ['landscape', 'Ngang']] },
      { key: 'border', label: 'Kẻ khung quanh mỗi trang', type: 'toggle', value: 'true' },
    ],
  },
  {
    id: 'fit', group: 'Trang và bố cục', name: 'Đổi khổ trang', icon: 'resize', run: 'fit',
    desc: 'Đưa mọi trang về cùng một khổ giấy, giữ nguyên tỉ lệ, căn giữa.',
    accept: 'pdf', suffix: 'doi_kho',
    fields: [
      { key: 'size', label: 'Khổ giấy', type: 'segment', value: 'A4', options: [['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['Letter', 'Letter']] },
      { key: 'orient', label: 'Hướng', type: 'segment', value: 'auto',
        options: [['auto', 'Theo trang', 'Trang ngang giữ ngang, trang dọc giữ dọc'], ['portrait', 'Dọc'], ['landscape', 'Ngang']] },
    ],
  },
  {
    id: 'booklet', group: 'Trang và bố cục', name: 'Sắp trang in sách', icon: 'book', run: 'booklet',
    desc: 'Sắp lại thứ tự, mỗi mặt giấy 2 trang. In 2 mặt (lật theo cạnh ngắn), gấp đôi xấp giấy là thành cuốn sách.',
    accept: 'pdf', suffix: 'in_sach',
    fields: [
      { key: 'sheet', label: 'Khổ giấy in', type: 'segment', value: 'A4',
        options: [['A4', 'A4', 'Trang thu nhỏ còn khổ A5'], ['A3', 'A3', 'Trang A4 giữ nguyên cỡ']] },
    ],
  },
  {
    id: 'sections', group: 'Trang và bố cục', name: 'Cắt trang, in poster', icon: 'poster', run: 'sections',
    desc: 'Cắt mỗi trang thành nhiều mảnh: tách bản scan 2 trang sách trên một mặt giấy, hoặc phóng to ra nhiều tờ để in rồi ghép thành poster.',
    accept: 'pdf', suffix: 'cat_trang',
    fields: [
      { key: 'mode', label: 'Cách cắt', type: 'segment', value: 'split',
        options: [['split', 'Giữ kích thước'], ['poster', 'Phóng to in poster']] },
      { key: 'cols', label: 'Chia theo chiều ngang', type: 'segment', value: '2', when: (v) => v.mode !== 'poster',
        options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] },
      { key: 'rows', label: 'Chia theo chiều dọc', type: 'segment', value: '1', when: (v) => v.mode !== 'poster',
        options: [['1', '1'], ['2', '2'], ['3', '3'], ['4', '4']] },
      { key: 'wide', label: 'Poster rộng bao nhiêu tờ', type: 'segment', value: '2', when: (v) => v.mode === 'poster',
        options: [['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']] },
      { key: 'paper', label: 'Khổ giấy in', type: 'segment', value: 'A4', when: (v) => v.mode === 'poster',
        options: [['A4', 'A4'], ['A3', 'A3']] },
    ],
  },
  {
    id: 'longpage', group: 'Trang và bố cục', name: 'Gộp thành 1 trang dài', icon: 'long', run: 'longpage',
    desc: 'Nối mọi trang thành một trang dài, đọc cuộn liền như trang web.',
    accept: 'pdf', suffix: 'trang_dai', fields: [],
  },
  {
    id: 'overlay', group: 'Trang và bố cục', name: 'Chồng 2 PDF', icon: 'layers', run: 'overlay',
    desc: 'Đặt trang của file thứ 2 (mẫu tiêu đề, khung, hình nền) dưới hoặc trên mọi trang của file thứ nhất.',
    accept: 'pdf', suffix: 'chong', together: true, min: 2, max: 2, roles: ['File chính', 'Lớp chồng'],
    fields: [
      { key: 'place', label: 'Lớp chồng nằm', type: 'segment', value: 'under',
        options: [['under', 'Dưới', 'Làm nền, chữ của file chính nằm trên'], ['over', 'Trên', 'Đè lên nội dung file chính']] },
      { key: 'repeat', label: 'Lớp chồng có nhiều trang', type: 'segment', value: 'first',
        options: [['first', 'Trang 1', 'Trang 1 của lớp chồng cho mọi trang'], ['cycle', 'Lần lượt', 'Trang 1 cho trang 1, trang 2 cho trang 2…']] },
    ],
  },
  {
    id: 'autorotate', group: 'Trang và bố cục', name: 'Tự xoay trang cho thẳng', icon: 'rotate',
    desc: 'Máy chủ nhận ra trang nào bị ngược, nằm ngang (thường gặp ở bản scan) rồi xoay lại cho thẳng.',
    path: 'misc/auto-rotate-pdf', accept: 'pdf', suffix: 'xoay_thang', slow: true,
    fixed: { detectionMode: 'auto', inferUndetected: 'true' }, fields: [],
  },
  {
    id: 'toc', group: 'Trang và bố cục', name: 'Sửa mục lục', icon: 'list',
    desc: 'Sửa mục lục (bookmark) hiện ở thanh bên của trình đọc PDF: tên chương và trang bắt đầu.',
    path: 'general/edit-table-of-contents', accept: 'pdf', suffix: 'muc_luc',
    fields: [
      { key: 'bookmarkData', label: 'Mục lục', type: 'toc', value: '[]' },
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
    check: (v) => (!v.password && !v.ownerPassword ? 'mật khẩu mở file hoặc mật khẩu quyền' : v.limits.length && !v.ownerPassword ? 'mật khẩu quyền (để chặn in, chép…)' : null),
    fields: [
      { key: 'password', label: 'Mật khẩu mở file', type: 'password', autocomplete: 'new-password',
        hint: 'Để trống nếu ai cũng mở được, chỉ giới hạn quyền bên dưới.' },
      { key: 'limits', label: 'Chặn', type: 'checks', flags: true, value: [],
        options: [['preventPrinting', 'In'], ['preventExtractContent', 'Chép chữ, ảnh'], ['preventModify', 'Sửa nội dung'],
          ['preventModifyAnnotations', 'Thêm ghi chú'], ['preventFillInForm', 'Điền form'], ['preventAssembly', 'Thêm, xoá, xoay trang']] },
      { key: 'ownerPassword', label: 'Mật khẩu quyền', type: 'password', autocomplete: 'new-password',
        when: (v) => v.limits.length > 0, hint: 'Khác mật khẩu mở file. Ai có mật khẩu này thì bỏ được các chặn ở trên.' },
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
    paint: watermarkPaint, // live preview drawn on the page thumbnails (previews.js)
    fixed: { watermarkType: 'text', alphabet: 'roman', widthSpacer: '50', heightSpacer: '50', customColor: '#9AA2C2',
      convertPDFToImage: 'false' },
    fields: [
      { key: 'watermarkText', label: 'Chữ đóng dấu', type: 'text', required: true, placeholder: 'vd: Bản nháp' },
      { key: 'fontSize', label: 'Cỡ chữ', type: 'range', value: 30, min: 12, max: 80, step: 2, unit: 'pt' },
      { key: 'rotation', label: 'Góc nghiêng', type: 'range', value: 45, min: 0, max: 90, step: 5, unit: '°' },
      { key: 'opacity', label: 'Độ đậm', type: 'range', value: 30, min: 10, max: 90, step: 5, unit: '%', send: (v) => String(v / 100) },
    ],
  },
  {
    id: 'autoredact', group: 'Bảo mật', name: 'Tự bôi đen', icon: 'redact',
    desc: 'Tìm rồi xoá hẳn các chữ cần giấu (tên, số tài khoản, email, số điện thoại…), phủ ô màu lên chỗ đó. Chỉ tìm được chữ thật: bản scan, ảnh thì dùng “Bôi đen bằng tay”.',
    path: 'security/auto-redact', accept: 'pdf', suffix: 'boi_den',
    paint: (v) => redactPaint(v, redactList(v)),
    // Plain words are escaped, the ticked kinds are patterns: all sent as one list of patterns
    fixed: (v) => ({ useRegex: 'true', listOfText: redactList(v) }),
    check: (v) => (redactList(v) ? null : 'chữ cần bôi đen hoặc chọn một loại thông tin'),
    fields: [
      { key: 'words', label: 'Chữ cần bôi đen (mỗi dòng một cụm)', type: 'textarea', omit: true, placeholder: 'Nguyễn Văn A\n0123456789' },
      { key: 'kinds', label: 'Bôi đen thêm mọi', type: 'checks', omit: true, value: [],
        options: Object.entries(REDACT).map(([k, [t]]) => [k, t]) },
      { key: 'wholeWordSearch', label: 'Chỉ khớp nguyên từ', type: 'toggle', value: 'false' },
      { key: 'caseSensitive', label: 'Phân biệt chữ hoa, thường', type: 'toggle', value: 'false' },
      { key: 'redactColor', label: 'Màu ô phủ', type: 'color', value: '#000000' },
      { key: 'convertPDFToImage', label: 'Chuyển trang thành ảnh sau khi bôi', type: 'toggle', value: 'false',
        hint: 'Chắc chắn không còn chữ ẩn bên dưới, nhưng file nặng hơn và không chọn được chữ.' },
    ],
  },
  {
    // Done in the browser (RedactBox.jsx + redact.js): the file is never sent, no sign-in needed
    id: 'redactbox', group: 'Bảo mật', name: 'Bôi đen bằng tay', icon: 'redactbox', custom: 'redact', suffix: 'boi_den',
    desc: 'Kéo ô phủ lên chỗ cần giấu trên trang PDF hoặc ảnh: bản scan, ảnh chụp CCCD, ảnh màn hình chuyển khoản… Làm ngay trên trình duyệt.',
    accept: 'pdfimg', fields: [],
  },
  {
    id: 'sanitize', group: 'Bảo mật', name: 'Làm sạch file', icon: 'spark',
    desc: 'Gỡ những thứ có thể nguy hiểm hoặc lộ thông tin trước khi gửi file cho người khác.',
    path: 'security/sanitize-pdf', accept: 'pdf', suffix: 'lam_sach',
    fields: [
      { key: 'removeJavaScript', label: 'Xoá JavaScript', type: 'toggle', value: 'true' },
      { key: 'removeEmbeddedFiles', label: 'Xoá file nhúng trong PDF', type: 'toggle', value: 'true' },
      { key: 'removeMetadata', label: 'Xoá thông tin file (tác giả, phần mềm tạo…)', type: 'toggle', value: 'true' },
      { key: 'removeXMPMetadata', label: 'Xoá metadata XMP', type: 'toggle', value: 'true' },
      { key: 'removeLinks', label: 'Xoá link (web, mở file)', type: 'toggle', value: 'false' },
      { key: 'removeFonts', label: 'Xoá font nhúng', type: 'toggle', value: 'false', hint: 'Chữ có thể hiện sai trên máy khác.' },
    ],
  },
  {
    id: 'stamp', group: 'Bảo mật', name: 'Con dấu, mã QR', icon: 'seal', run: 'stamp',
    desc: 'Đóng dấu chữ, ảnh (con dấu, chữ ký) hoặc mã QR ở một góc, hay kéo thả tới bao nhiêu chỗ tuỳ ý. Tick trang để chỉ đóng các trang đó.',
    accept: 'pdf', suffix: 'dau', pagePick: 'pages',
    check: (v) => (v.stampType === 'image' ? (v.stampImage ? null : 'ảnh con dấu')
      : v.stampType === 'qr' ? (v.qrText.trim() ? null : 'nội dung mã QR') : v.stampText.trim() ? null : 'nội dung dấu'),
    fields: [
      { key: 'stampType', label: 'Loại dấu', type: 'segment', value: 'text', options: [['text', 'Chữ'], ['image', 'Ảnh'], ['qr', 'Mã QR']] },
      { key: 'stampText', label: 'Nội dung', type: 'pattern', value: '', placeholder: 'vd: ĐÃ THANH TOÁN', when: (v) => v.stampType === 'text',
        tokens: [['{date}', 'Ngày hôm nay'], ['{currentPage}', 'Số trang'], ['{totalPage}', 'Tổng số trang']],
        sample: (t) => t.replaceAll('{date}', new Date().toLocaleDateString('vi-VN')).replaceAll('{currentPage}', '3').replaceAll('{totalPage}', '12') },
      { key: 'qrText', label: 'Nội dung mã QR', type: 'text', value: '', placeholder: 'Link hoặc chữ bất kỳ', when: (v) => v.stampType === 'qr' },
      { key: 'stampImage', label: 'Ảnh con dấu, chữ ký', type: 'file', accept: 'image/png,image/jpeg,image/webp', when: (v) => v.stampType === 'image',
        hint: 'Ảnh PNG nền trong suốt cho đẹp nhất.' },
      { key: 'font', label: 'Font chữ', type: 'font', value: 'roboto', when: (v) => v.stampType === 'text' },
      { key: 'bold', label: 'Chữ đậm', type: 'toggle', value: 'true', when: (v) => v.stampType === 'text' },
      { key: 'pos', label: 'Vị trí', type: 'place', value: 'tr', multi: true,
        options: [['tl', 'Trên trái'], ['tc', 'Trên giữa'], ['tr', 'Trên phải'], ['ml', 'Giữa trái'], ['mc', 'Chính giữa'],
          ['mr', 'Giữa phải'], ['bl', 'Dưới trái'], ['bc', 'Dưới giữa'], ['br', 'Dưới phải']] },
      { key: 'size', label: 'Cỡ chữ', type: 'range', value: 40, min: 10, max: 160, step: 2, unit: ' pt', when: (v) => v.stampType === 'text' },
      { key: 'width', label: 'Chiều rộng', type: 'range', value: 120, min: 30, max: 400, step: 5, unit: ' pt', when: (v) => v.stampType !== 'text' },
      { key: 'rotation', label: 'Góc xoay', type: 'range', value: 0, min: -90, max: 90, step: 5, unit: '°' },
      { key: 'opacity', label: 'Độ đậm', type: 'range', value: 80, min: 10, max: 100, step: 5, unit: '%' },
      { key: 'customColor', label: 'Màu chữ', type: 'color', value: '#d0021b', when: (v) => v.stampType === 'text' },
    ],
  },
  {
    id: 'certsign', group: 'Bảo mật', name: 'Ký số', icon: 'sign',
    desc: 'Ký file bằng chứng thư số của bạn (file .p12/.pfx hoặc .pem). Ký sau cùng: sửa file sau khi ký sẽ làm hỏng chữ ký.',
    path: 'security/cert-sign', accept: 'pdf', suffix: 'da_ky',
    check: (v) => (v.certType === 'PEM' ? (v.privateKeyFile && v.certFile ? null : 'file khoá và file chứng thư') : v.p12File ? null : 'file chứng thư .p12/.pfx'),
    fields: [
      { key: 'certType', label: 'Loại chứng thư', type: 'segment', value: 'PKCS12', options: [['PKCS12', 'P12 / PFX'], ['PEM', 'PEM']] },
      { key: 'p12File', label: 'File chứng thư (.p12, .pfx)', type: 'file', accept: '.p12,.pfx', when: (v) => v.certType === 'PKCS12' },
      { key: 'privateKeyFile', label: 'File khoá riêng (.pem, .key)', type: 'file', accept: '.pem,.key', when: (v) => v.certType === 'PEM' },
      { key: 'certFile', label: 'File chứng thư (.pem, .crt, .cer)', type: 'file', accept: '.pem,.crt,.cer,.der', when: (v) => v.certType === 'PEM' },
      { key: 'password', label: 'Mật khẩu chứng thư', type: 'password', autocomplete: 'off', hint: 'Để trống nếu chứng thư không có mật khẩu.' },
      { key: 'name', label: 'Tên người ký', type: 'text' },
      { key: 'reason', label: 'Lý do ký', type: 'text', placeholder: 'vd: Phê duyệt' },
      { key: 'location', label: 'Nơi ký', type: 'text', placeholder: 'vd: Hà Nội' },
      { key: 'showSignature', label: 'Hiện ô chữ ký trên trang', type: 'toggle', value: 'false' },
      { key: 'pageNumber', label: 'Trang hiện chữ ký', type: 'number', value: '1', min: 1, when: (v) => v.showSignature === 'true' },
    ],
  },
  {
    id: 'unsign', group: 'Bảo mật', name: 'Gỡ chữ ký số', icon: 'unlock',
    desc: 'Bỏ các chữ ký số trong file (để sửa tiếp hoặc ký lại).',
    path: 'security/remove-cert-sign', accept: 'pdf', suffix: 'bo_chu_ky', fields: [],
  },
  {
    id: 'verify', group: 'Bảo mật', name: 'Kiểm tra chữ ký số', icon: 'verify',
    desc: 'Xem file có chữ ký số không, ai ký, ký lúc nào, file có bị sửa sau khi ký không. Kết quả là báo cáo JSON, bấm con mắt để xem.',
    path: 'security/validate-signature', accept: 'pdf', suffix: 'kiem_tra_chu_ky', fields: [],
  },
  {
    id: 'info', group: 'Bảo mật', name: 'Thông tin file', icon: 'info',
    desc: 'Mọi thông tin của file: tác giả, phần mềm tạo, font, form, quyền, mã hoá, kích thước từng trang. Kết quả là báo cáo JSON.',
    path: 'security/get-info-on-pdf', accept: 'pdf', suffix: 'thong_tin', slow: true, fields: [],
  },

  // ---------- Tiện ích ----------
  {
    id: 'metadata', group: 'Tiện ích', name: 'Sửa thông tin file', icon: 'tag',
    desc: 'Sửa tiêu đề, tác giả, chủ đề, từ khoá (hiện khi xem thuộc tính file). Ô để trống sẽ bị xoá.',
    path: 'misc/update-metadata', accept: 'pdf', suffix: 'thong_tin_moi',
    prefill: readInfo,
    fields: [
      { key: 'deleteAll', label: 'Xoá hết thông tin của file', type: 'toggle', value: 'false' },
      { key: 'title', label: 'Tiêu đề', type: 'text', when: keepInfo },
      { key: 'author', label: 'Tác giả', type: 'text', when: keepInfo },
      { key: 'subject', label: 'Chủ đề', type: 'text', when: keepInfo },
      { key: 'keywords', label: 'Từ khoá', type: 'text', when: keepInfo },
      { key: 'creator', label: 'Phần mềm soạn', type: 'text', when: keepInfo },
      { key: 'producer', label: 'Phần mềm tạo PDF', type: 'text', when: keepInfo },
    ],
  },
  {
    id: 'flatten', group: 'Tiện ích', name: 'Làm phẳng', icon: 'flatten',
    desc: 'Khoá nội dung form và ghi chú vào trang: không ai sửa được nữa, in ra đúng như thấy.',
    path: 'misc/flatten', accept: 'pdf', suffix: 'phang',
    fields: [
      { key: 'flattenOnlyForms', label: 'Làm phẳng', type: 'segment', value: 'true',
        options: [['true', 'Chỉ form', 'Giữ chữ chọn được'], ['false', 'Cả trang', 'Mỗi trang thành một ảnh']] },
      { key: 'renderDpi', label: 'Độ nét', type: 'range', value: 200, min: 100, max: 400, step: 50, unit: ' dpi', when: (v) => v.flattenOnlyForms === 'false' },
    ],
  },
  {
    id: 'repair', group: 'Tiện ích', name: 'Sửa file lỗi', icon: 'wrench',
    desc: 'Thử cứu file PDF không mở được hoặc báo lỗi.', path: 'misc/repair', accept: 'pdf', suffix: 'da_sua_loi', slow: true,
    failHint: 'File hỏng quá nặng, không cứu được.', fields: [],
  },
  {
    id: 'extractimg', group: 'Tiện ích', name: 'Lấy ảnh trong file', icon: 'image',
    desc: 'Lấy ra mọi ảnh có trong file PDF, đúng chất lượng gốc. Kết quả là file ZIP.',
    path: 'misc/extract-images', accept: 'pdf', suffix: 'anh',
    fields: [
      { key: 'format', label: 'Định dạng', type: 'segment', value: 'png', options: [['png', 'PNG'], ['jpeg', 'JPG'], ['gif', 'GIF']] },
    ],
  },
  {
    id: 'scans', group: 'Tiện ích', name: 'Tách ảnh scan', icon: 'scan',
    desc: 'Scan nhiều ảnh (giấy tờ, ảnh chụp) trên một mặt kính: tự tìm, cắt và xoay thẳng từng ảnh.',
    path: 'misc/extract-image-scans', accept: 'pdfimg', suffix: 'anh_tach', slow: true,
    failHint: 'Có thể không tìm thấy ảnh nào trong trang.', fields: [],
  },
  {
    id: 'noimg', group: 'Tiện ích', name: 'Xoá ảnh trong file', icon: 'noimage',
    desc: 'Bỏ hết ảnh, chỉ giữ chữ: file nhẹ hơn, in tiết kiệm mực.', path: 'general/remove-image-pdf', accept: 'pdf', suffix: 'khong_anh', fields: [],
  },
  {
    id: 'colors', group: 'Tiện ích', name: 'Đổi màu', icon: 'palette',
    desc: 'Đảo màu, chuyển sang đen trắng hoặc tương phản cao cho dễ đọc.',
    path: 'misc/replace-invert-pdf', accept: 'pdf', suffix: 'doi_mau', slow: true, paint: colorsPaint,
    fields: [
      { key: 'replaceAndInvertOption', label: 'Kiểu', type: 'segment', value: 'COLOR_SPACE_CONVERSION',
        options: [['COLOR_SPACE_CONVERSION', 'Đen trắng'], ['FULL_INVERSION', 'Đảo màu'], ['HIGH_CONTRAST_COLOR', 'Tương phản'], ['CUSTOM_COLOR', 'Tự chọn']] },
      { key: 'highContrastColorCombination', label: 'Phối màu', type: 'segment', value: 'WHITE_TEXT_ON_BLACK',
        when: (v) => v.replaceAndInvertOption === 'HIGH_CONTRAST_COLOR',
        options: [['WHITE_TEXT_ON_BLACK', 'Trắng/đen'], ['BLACK_TEXT_ON_WHITE', 'Đen/trắng'], ['YELLOW_TEXT_ON_BLACK', 'Vàng/đen'], ['GREEN_TEXT_ON_BLACK', 'Xanh/đen']] },
      { key: 'textColor', label: 'Màu chữ', type: 'color', value: '#000000', when: (v) => v.replaceAndInvertOption === 'CUSTOM_COLOR', send: hexToInt },
      { key: 'backGroundColor', label: 'Màu nền', type: 'color', value: '#fff8e7', when: (v) => v.replaceAndInvertOption === 'CUSTOM_COLOR', send: hexToInt },
    ],
  },
  {
    id: 'scanner', group: 'Tiện ích', name: 'Giả lập bản scan', icon: 'scanner',
    desc: 'Làm file trông như được in ra rồi scan lại (hơi nghiêng, có nhiễu).',
    path: 'misc/scanner-effect', accept: 'pdf', suffix: 'ban_scan', slow: true, paint: scannerPaint,
    fixed: { border: '20', rotate: '0', rotateVariance: '2', advancedEnabled: 'false' },
    fields: [
      { key: 'quality', label: 'Chất lượng', type: 'segment', value: 'high', options: [['high', 'Cao'], ['medium', 'Vừa'], ['low', 'Thấp']] },
      { key: 'rotation', label: 'Độ nghiêng', type: 'segment', value: 'slight', options: [['none', 'Không'], ['slight', 'Nhẹ'], ['moderate', 'Vừa'], ['severe', 'Nhiều']] },
      { key: 'colorspace', label: 'Màu', type: 'segment', value: 'grayscale', options: [['grayscale', 'Đen trắng'], ['color', 'Màu']] },
      { key: 'yellowish', label: 'Giấy hơi ngả vàng', type: 'toggle', value: 'false' },
    ],
  },
  {
    id: 'attach', group: 'Tiện ích', name: 'Đính kèm file', icon: 'attach',
    desc: 'Đính kèm file khác (Excel, ảnh, Word…) vào trong file PDF, mở bằng thanh đính kèm của trình đọc PDF.',
    path: 'misc/add-attachments', accept: 'pdf', suffix: 'dinh_kem',
    check: (v) => (v.attachments?.length ? null : 'file cần đính kèm'),
    fields: [
      { key: 'attachments', label: 'File đính kèm', type: 'file', multiple: true, value: [], hint: 'Tối đa 50 MB mỗi file.' },
    ],
  },
  {
    id: 'getattach', group: 'Tiện ích', name: 'Lấy file đính kèm', icon: 'download',
    desc: 'Lấy ra các file được đính kèm trong file PDF. Kết quả là file ZIP.',
    path: 'misc/extract-attachments', accept: 'pdf', suffix: 'dinh_kem',
    failHint: 'Có thể file không có file đính kèm nào.', fields: [],
  },
  {
    id: 'showjs', group: 'Tiện ích', name: 'Xem JavaScript trong file', icon: 'code',
    desc: 'Xem các đoạn mã JavaScript giấu trong file PDF (kiểm tra file lạ trước khi mở bằng Acrobat).',
    path: 'misc/show-javascript', accept: 'pdf', suffix: 'javascript', fields: [],
  },
  {
    id: 'decompress', group: 'Tiện ích', name: 'Giải nén PDF', icon: 'unzip',
    desc: 'Bỏ nén bên trong file để xem, sửa mã PDF bằng trình soạn thảo. File sẽ nặng hơn nhiều.',
    path: 'misc/decompress-pdf', accept: 'pdf', suffix: 'giai_nen', fields: [],
  },
];

export const GROUPS = [...new Set(TOOLS.map((t) => t.group))];
// Icon of each group header in the tool list
export const GROUP_ICON = { 'Chỉnh sửa': 'edit', 'Trang và bố cục': 'grid', 'Tối ưu': 'sliders', 'Từ PDF': 'export', 'Sang PDF': 'import', 'Bảo mật': 'shield', 'Tiện ích': 'wrench' };

export const ACCEPT = {
  pdf: { attr: 'application/pdf,.pdf', test: (f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf', word: 'file PDF' },
  office: { attr: '.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.odp,.rtf,.csv,.txt',
    test: (f) => /\.(docx?|xlsx?|pptx?|od[tsp]|rtf|csv|txt)$/i.test(f.name), word: 'file Office' },
  web: { attr: '.html,.md,.markdown,.zip', test: (f) => /\.(html|md|markdown|zip)$/i.test(f.name), word: 'file HTML, Markdown hoặc ZIP' },
  email: { attr: '.eml,.msg', test: (f) => /\.(eml|msg)$/i.test(f.name), word: 'file email' },
  ebook: { attr: '.epub,.mobi,.azw3,.fb2', test: (f) => /\.(epub|mobi|azw3|fb2)$/i.test(f.name), word: 'file ebook' },
  svg: { attr: '.svg,image/svg+xml', test: (f) => /\.svg$/i.test(f.name), word: 'file SVG' },
  pdfimg: { attr: 'application/pdf,.pdf,image/*', test: (f) => /\.(pdf|jpe?g|png|webp|gif|bmp|tiff?)$/i.test(f.name) || /^image\/|pdf/.test(f.type), word: 'file PDF hoặc ảnh' },
  image: { attr: 'image/jpeg,image/png,image/webp,image/gif,image/bmp,image/tiff', test: (f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|tiff?)$/i.test(f.name), word: 'ảnh' },
};

/** Default option values of a tool. */
export const defaults = (tool) => Object.fromEntries(tool.fields.map((f) => [f.key, f.value ?? (f.type === 'checks' ? [] : '')]));
