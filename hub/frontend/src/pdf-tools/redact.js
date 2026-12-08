// "Bôi đen bằng tay": boxes dragged on the pages of a PDF or on an image, burnt into the pixels in the browser
// (nothing is sent to the server). Works on scans and photos, where "Tự bôi đen" finds no text.
//
// A box is { x, y, w, h }: fractions of the page / image as shown, from its top-left corner.
// PDF: a page with boxes becomes an image of the page with the boxes painted on it, so nothing (text, images,
// layers) is left underneath; pages without boxes are copied as they are.

/** Smallest box kept, fraction of the side (a click without dragging draws nothing). */
export const MIN_BOX = 0.004;

const clamp = (v) => Math.min(1, Math.max(0, v));

/** Box between two dragged points (fractions, any order), kept inside the page; null when too small. */
export function boxOf(a, b) {
  const x0 = clamp(Math.min(a.x, b.x));
  const y0 = clamp(Math.min(a.y, b.y));
  const x1 = clamp(Math.max(a.x, b.x));
  const y1 = clamp(Math.max(a.y, b.y));
  if (x1 - x0 < MIN_BOX || y1 - y0 < MIN_BOX) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Number of boxes of { page: [box] }. */
export const boxCount = (byPage) => Object.values(byPage).reduce((a, l) => a + l.length, 0);

/** Pages that have boxes, in order. */
export const boxedPages = (byPage) => Object.keys(byPage).map(Number).filter((n) => byPage[n].length).sort((a, b) => a - b);

/** Pixel rectangle of a box on a W x H canvas, rounded outwards (a box never leaves a thin line uncovered). */
export function boxPixels(b, W, H) {
  const E = 1e-6; // float noise: 0.3 * 500 = 150.00000000000003 is still 150
  const x0 = Math.max(0, Math.floor(b.x * W + E));
  const y0 = Math.max(0, Math.floor(b.y * H + E));
  const x1 = Math.min(W, Math.ceil((b.x + b.w) * W - E));
  const y1 = Math.min(H, Math.ceil((b.y + b.h) * H - E));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function paintBoxes(ctx, W, H, boxes, color) {
  ctx.fillStyle = color;
  for (const b of boxes) {
    const r = boxPixels(b, W, H);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  }
}

export const isPdfFile = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/** Output type of an image: PNG and WebP stay so, anything else (JPEG, GIF, BMP…) becomes JPEG. */
export function imageOut(file) {
  if (/png$/i.test(file.type) || /\.png$/i.test(file.name)) return { type: 'image/png', ext: 'png' };
  if (/webp$/i.test(file.type) || /\.webp$/i.test(file.name)) return { type: 'image/webp', ext: 'webp' };
  return { type: 'image/jpeg', ext: 'jpg' };
}

const toBlob = (canvas, type, q) => new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('Trình duyệt không tạo được ảnh (ảnh quá lớn?).'))), type, q));

/** Image with the boxes painted on it, same size. Metadata of the original (EXIF: place, camera…) is not kept. */
export async function redactImage(file, boxes, color) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Không đọc được ảnh này.'); });
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width;
  canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  const out = imageOut(file);
  if (out.type === 'image/jpeg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height); }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  paintBoxes(ctx, canvas.width, canvas.height, boxes, color);
  const blob = await toBlob(canvas, out.type, 0.92);
  canvas.width = canvas.height = 0;
  return blob;
}

/**
 * PDF with the pages that have boxes replaced by an image of the page (dpi) with the boxes painted.
 * byPage: { pageNumber (1-based): [box] }. Returns a PDF Blob.
 */
export async function redactPdf(file, byPage, color, dpi) {
  const [{ PDFDocument }, { openPdf }] = await Promise.all([import('pdf-lib'), import('./PagePreview.jsx')]);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let src;
  try {
    src = await PDFDocument.load(bytes);
  } catch (e) {
    throw new Error(/encrypt/i.test(e?.message || '') ? 'File có mật khẩu: bỏ mật khẩu trước (công cụ Bỏ mật khẩu).' : 'Không đọc được file PDF này.');
  }
  const out = await PDFDocument.create();
  const total = src.getPageCount();
  const keep = [...Array(total).keys()].filter((i) => !byPage[i + 1]?.length);
  const copied = new Map((await out.copyPages(src, keep)).map((p, j) => [keep[j], p]));
  const { doc, destroy } = await openPdf(new Blob([bytes]));
  try {
    for (let i = 0; i < total; i++) {
      if (copied.has(i)) { out.addPage(copied.get(i)); continue; }
      const page = await doc.getPage(i + 1);
      const vp1 = page.getViewport({ scale: 1 }); // the page as shown (its rotation applied)
      // Within what browsers draw (~24 M pixels, side 16k)
      const scale = Math.min(dpi / 72, Math.sqrt(24e6 / (vp1.width * vp1.height)), 16000 / vp1.width, 16000 / vp1.height);
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      paintBoxes(ctx, canvas.width, canvas.height, byPage[i + 1], color);
      const jpg = await toBlob(canvas, 'image/jpeg', 0.9);
      canvas.width = canvas.height = 0;
      const img = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
      out.addPage([vp1.width, vp1.height]).drawImage(img, { x: 0, y: 0, width: vp1.width, height: vp1.height });
    }
  } finally {
    destroy();
  }
  return new Blob([await out.save()], { type: 'application/pdf' });
}
