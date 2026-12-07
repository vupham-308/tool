import { degrees, PDFDocument, rgb, StandardFonts } from 'pdf-lib';

// Page layout tools done in the browser with pdf-lib (group "Trang và bố cục" of tools.js and "Sửa PDF"):
// nothing is sent to the server. Every op takes the chosen files and options and returns a PDF Blob.
//
// "Visual" = the page as it is shown (its /Rotate applied, CropBox), what the user sees and chooses on.
// Pages are placed as embedded pages (Form XObjects), so the visible content is kept as vectors; links, form
// fields and comments of the source pages are not carried over by the layout tools (they are by Sửa PDF).

export const SIZES = { A3: [842, 1191], A4: [595, 842], A5: [420, 595], Letter: [612, 792] };

const rotOf = (p) => ((p.getRotation().angle % 360) + 360) % 360;

/** Visual size [width, height] of a page. */
export function vsize(p) {
  const b = p.getCropBox();
  return rotOf(p) % 180 ? [b.height, b.width] : [b.width, b.height];
}

/**
 * Visual rectangle of a page, as fractions 0..1 of the visual page from its bottom-left corner
 * { x0, y0, x1, y1 }, to the same rectangle in the page's own coordinates { x, y, width, height }.
 * The page is shown turned clockwise by its rotation r; this undoes it.
 */
export function toPageRect(p, { x0, y0, x1, y1 }) {
  const { x, y, width: w, height: h } = p.getCropBox();
  const r = rotOf(p);
  let X0, X1, Y0, Y1;
  if (r === 0) { X0 = x0; X1 = x1; Y0 = y0; Y1 = y1; }
  else if (r === 90) { Y0 = x0; Y1 = x1; X0 = 1 - y1; X1 = 1 - y0; }
  else if (r === 180) { X0 = 1 - x1; X1 = 1 - x0; Y0 = 1 - y1; Y1 = 1 - y0; }
  else { X0 = y0; X1 = y1; Y0 = 1 - x1; Y1 = 1 - x0; }
  return { x: x + X0 * w, y: y + Y0 * h, width: (X1 - X0) * w, height: (Y1 - Y0) * h };
}

const bbox = (r) => ({ left: r.x, bottom: r.y, right: r.x + r.width, top: r.y + r.height });

/**
 * Embeds a page of another document (only the given page rectangle, default: its CropBox). A page with nothing
 * drawn on it (no content stream, pdf-lib cannot embed it) gives a blank stand-in of the same size.
 */
const embed = (out, page, rect = page.getCropBox()) => (page.node.Contents()
  ? out.embedPage(page, bbox(rect)) : { blank: true, width: rect.width, height: rect.height });

/**
 * Draws an embedded page turned clockwise by q degrees, as large as fits in rect (page coordinates of target),
 * centred. scale: force this scale instead. align 'top-left' puts it in the top-left corner. Returns the placed
 * rectangle.
 */
function drawFit(target, emb, q, rect, { scale, align } = {}) {
  const ew = emb.width;
  const eh = emb.height;
  const [vw, vh] = q % 180 ? [eh, ew] : [ew, eh];
  const s = scale ?? Math.min(rect.width / vw, rect.height / vh);
  const bx = align === 'top-left' ? rect.x : rect.x + (rect.width - vw * s) / 2;
  const by = align === 'top-left' ? rect.y + rect.height - vh * s : rect.y + (rect.height - vh * s) / 2;
  const at = {
    0: { x: bx, y: by, rotate: degrees(0) },
    90: { x: bx, y: by + ew * s, rotate: degrees(-90) },
    180: { x: bx + ew * s, y: by + eh * s, rotate: degrees(180) },
    270: { x: bx + eh * s, y: by, rotate: degrees(90) },
  }[q];
  if (!emb.blank) target.drawPage(emb, { ...at, xScale: s, yScale: s });
  return { x: bx, y: by, width: vw * s, height: vh * s };
}

const load = async (file) => {
  try {
    return await PDFDocument.load(await file.arrayBuffer());
  } catch (e) {
    throw new Error(/encrypt/i.test(e?.message) ? 'File có mật khẩu: gỡ mật khẩu trước (công cụ Gỡ mật khẩu).' : 'Không đọc được file PDF này.');
  }
};
const save = async (doc) => new Blob([await doc.save()], { type: 'application/pdf' });

/** "1,3,5" (ticked pages, 1-based) -> Set, or null when nothing is ticked. */
const pageSet = (s) => (s ? new Set(String(s).split(',').map(Number)) : null);

// ---------- the tools ----------

/**
 * Text in any language drawn on a canvas (browser fonts) and embedded as a sharp PNG: { img, width, height,
 * descent } in points, the baseline `descent` above the image bottom.
 */
async function textImage(doc, text, size) {
  const S = 8; // pixels per point: sharp when printed
  const font = `${size * S}px "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif`;
  const c = document.createElement('canvas');
  let ctx = c.getContext('2d');
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 2;
  c.width = w;
  c.height = Math.ceil(size * S * 1.35);
  ctx = c.getContext('2d');
  ctx.font = font;
  ctx.fillStyle = '#1a1a1a';
  const base = Math.round(size * S * 1.05);
  ctx.fillText(text, 1, base);
  const png = await new Promise((ok) => c.toBlob(ok, 'image/png'));
  const img = await doc.embedPng(await png.arrayBuffer());
  return { img, width: w / S, height: c.height / S, descent: (c.height - base) / S };
}

/**
 * Page numbers. v: { pos: bl|bc|br|tl|tc|tr, format (with {currentPage}, {totalPage}), start, size, skipFirst },
 * extra.pages: ticked.
 */
async function pagenum([file], v, extra) {
  const doc = await load(file);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const pages = doc.getPages();
  const only = pageSet(extra.pages);
  const start = Math.max(0, Math.round(Number(v.start) || 1));
  const total = pages.length + start - 1;
  const size = Number(v.size) || 11;
  const format = v.format || '{currentPage}';
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i];
    if (only && !only.has(i + 1)) continue;
    if (v.skipFirst === 'true' && i === 0) continue;
    const text = format.replaceAll('{currentPage}', String(i + start)).replaceAll('{totalPage}', String(total));
    if (!text.trim()) continue;
    const [W, H] = vsize(p);
    const m = Math.min(28, W * 0.06, H * 0.06); // ~1 cm from the edge
    // Helvetica of the PDF has no Vietnamese letters (ố, ạ…): such text is drawn in the browser and placed as an image
    let tw = null;
    try { tw = font.widthOfTextAtSize(text, size); } catch { /* not in WinAnsi */ }
    const pic = tw == null ? await textImage(doc, text, size) : null;
    if (pic) tw = pic.width;
    const x = v.pos[1] === 'l' ? m : v.pos[1] === 'r' ? W - m - tw : (W - tw) / 2;
    const y = v.pos[0] === 'b' ? m : H - m - size * 0.72; // baseline
    const at = (yy) => toPageRect(p, { x0: x / W, y0: yy / H, x1: x / W, y1: yy / H });
    const rotate = degrees(rotOf(p));
    if (pic) {
      const pt = at(y - pic.descent);
      p.drawImage(pic.img, { x: pt.x, y: pt.y, width: pic.width, height: pic.height, rotate });
    } else {
      const pt = at(y);
      p.drawText(text, { x: pt.x, y: pt.y, size, font, color: rgb(0.1, 0.1, 0.1), rotate });
    }
  }
  return save(doc);
}

const NUP = { 2: [2, 1, true], 4: [2, 2, false], 6: [3, 2, true], 9: [3, 3, false], 16: [4, 4, false] }; // cols, rows, landscape

/** Several pages on one sheet. v: { per, sheet, border }. */
async function nup([file], v) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const [cols, rows, land] = NUP[v.per] || NUP[4];
  const [a, b] = SIZES[v.sheet] || SIZES.A4;
  const [SW, SH] = land ? [b, a] : [a, b];
  const M = 20;
  const G = 10;
  const cw = (SW - 2 * M - (cols - 1) * G) / cols;
  const ch = (SH - 2 * M - (rows - 1) * G) / rows;
  const pages = src.getPages();
  let sheet = null;
  for (let i = 0; i < pages.length; i++) {
    const k = i % (cols * rows);
    if (k === 0) sheet = out.addPage([SW, SH]);
    const c = k % cols;
    const r = Math.floor(k / cols);
    const cell = { x: M + c * (cw + G), y: SH - M - (r + 1) * ch - r * G, width: cw, height: ch };
    const placed = drawFit(sheet, await embed(out, pages[i]), rotOf(pages[i]), cell);
    if (v.border === 'true') {
      sheet.drawRectangle({ ...placed, borderColor: rgb(0.6, 0.6, 0.6), borderWidth: 0.6 });
    }
  }
  return save(out);
}

/** Every page fitted on a paper size, same proportions, centred. v: { size, orient: auto|portrait|landscape }. */
async function fit([file], v) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const [a, b] = SIZES[v.size] || SIZES.A4;
  for (const p of src.getPages()) {
    const [W, H] = vsize(p);
    const land = v.orient === 'landscape' || (v.orient === 'auto' && W > H);
    const [PW, PH] = land ? [b, a] : [a, b];
    const page = out.addPage([PW, PH]);
    drawFit(page, await embed(out, p), rotOf(p), { x: 0, y: 0, width: PW, height: PH });
  }
  return save(out);
}

/**
 * Booklet: pages ordered and put two by two on sheets so that the printed stack (both sides, flip on the short
 * edge), folded in the middle, reads in order. Blank pages are added to reach a multiple of 4.
 * v: { sheet: A4 (pages shrunk to A5) | A3 (pages stay A4) }.
 */
async function booklet([file], v) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const pages = src.getPages();
  const n = Math.ceil(pages.length / 4) * 4;
  const [a, b] = v.sheet === 'A3' ? SIZES.A3 : SIZES.A4;
  const [SW, SH] = [b, a]; // landscape sheet, two portrait halves
  const embs = [];
  for (const p of pages) embs.push(await embed(out, p));
  const put = async (sheet, idx, left) => {
    if (idx >= pages.length) return; // blank
    drawFit(sheet, embs[idx], rotOf(pages[idx]), { x: left ? 0 : SW / 2, y: 0, width: SW / 2, height: SH });
  };
  for (let s = 0; s < n / 4; s++) {
    const front = out.addPage([SW, SH]);
    await put(front, n - 1 - 2 * s, true);
    await put(front, 2 * s, false);
    const back = out.addPage([SW, SH]);
    await put(back, 2 * s + 1, true);
    await put(back, n - 2 - 2 * s, false);
  }
  return save(out);
}

/** Each page cut into cols x rows pieces, each piece a page (reading order). v: { cols, rows }. */
async function sections([file], v) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const cols = Number(v.cols) || 2;
  const rows = Number(v.rows) || 1;
  for (const p of src.getPages()) {
    const [W, H] = vsize(p);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const rect = toPageRect(p, { x0: c / cols, x1: (c + 1) / cols, y0: 1 - (r + 1) / rows, y1: 1 - r / rows });
        const page = out.addPage([W / cols, H / rows]);
        drawFit(page, await embed(out, p, rect), rotOf(p), { x: 0, y: 0, width: W / cols, height: H / rows });
      }
    }
  }
  return save(out);
}

/** Poster: each page enlarged to `cols` sheets wide and cut into sheets of paper. v: { cols, paper }. */
async function poster([file], v) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const cols = Number(v.cols) || 2;
  const [PW, PH] = SIZES[v.paper] || SIZES.A4;
  for (const p of src.getPages()) {
    const [W, H] = vsize(p);
    const s = (cols * PW) / W;
    const tw = PW / s;
    const th = PH / s;
    const rows = Math.ceil(H / th - 1e-6);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const top = H - r * th;
        const bottom = Math.max(0, top - th);
        const left = c * tw;
        const right = Math.min(W, left + tw);
        const rect = toPageRect(p, { x0: left / W, x1: right / W, y0: bottom / H, y1: top / H });
        const page = out.addPage([PW, PH]);
        drawFit(page, await embed(out, p, rect), rotOf(p), { x: 0, y: 0, width: PW, height: PH }, { scale: s, align: 'top-left' });
      }
    }
  }
  return save(out);
}

/** All pages one under the other on one long page (each keeps its size, centred). */
async function longpage([file]) {
  const src = await load(file);
  const out = await PDFDocument.create();
  const pages = src.getPages();
  const sizes = pages.map(vsize);
  const W = Math.max(...sizes.map((s) => s[0]));
  const H = sizes.reduce((t, s) => t + s[1], 0);
  const page = out.addPage([W, H]);
  let top = H;
  for (let i = 0; i < pages.length; i++) {
    const [w, h] = sizes[i];
    drawFit(page, await embed(out, pages[i]), rotOf(pages[i]), { x: (W - w) / 2, y: top - h, width: w, height: h });
    top -= h;
  }
  return save(out);
}

/**
 * Overlay: the pages of the 2nd file drawn under (background, letterhead) or over every page of the 1st.
 * v: { place: under|over, repeat: first|cycle }. Each layer page is fitted on the page, same proportions.
 */
async function overlay([file, layerFile], v) {
  const doc = await load(file);
  const layer = await load(layerFile);
  const lps = layer.getPages();
  const embs = [];
  for (const lp of lps) embs.push(await embed(doc, lp));
  const q = (s) => doc.context.register(doc.context.stream(s));
  doc.getPages().forEach((p, i) => {
    const k = v.repeat === 'cycle' ? i % lps.length : 0;
    // Keep the page's own drawing state out of the new drawing: q ... Q around its content
    p.node.normalize(); // Contents as an array
    p.node.wrapContentStreams(q('q\n'), q('\nQ'));
    drawFit(p, embs[k], (rotOf(lps[k]) - rotOf(p) + 360) % 360, p.getCropBox());
    if (v.place === 'under' && !embs[k].blank) {
      // The layer was added as the last content stream: move it first, so the page is drawn over it
      const contents = p.node.Contents();
      const last = contents.get(contents.size() - 1);
      contents.remove(contents.size() - 1);
      contents.insert(0, last);
    }
  });
  return save(doc);
}

const OPS = { pagenum, nup, fit, booklet, sections, poster, longpage, overlay };

/** Runs the layout tool `op` (tools.js `run`) on the files. extra: { pages: "1,3" } for ticked pages. */
export function runLocal(op, files, values, extra = {}) {
  return OPS[op](files, values, extra);
}
