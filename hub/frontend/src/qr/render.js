// Draws a QR code as SVG from the module grid of the `qrcode` package, with our own styling
// (dot shape, finder "eye" shape, colors, logo, caption). PNG = this SVG drawn on a canvas (raster.js).
import QRCode from 'qrcode';

export const DOTS = { square: 'Vuông', rounded: 'Bo tròn liền', dots: 'Chấm tròn', soft: 'Vuông bo nhỏ' };
export const EYES = { square: 'Vuông', rounded: 'Bo góc', circle: 'Tròn' };
export const LEVELS = { L: 'L · 7%', M: 'M · 15%', Q: 'Q · 25%', H: 'H · 30%' };

export const DEFAULT_STYLE = {
  fg: '#1A1F35', bg: '#FFFFFF', eyeColor: '', transparent: false,
  dot: 'square', eye: 'square', level: 'M', margin: 4,
  logo: '', logoSize: 0.22,
  label: '', labelColor: '',
};

/** Module grid for `text`, or throws a readable error. */
export function matrix(text, level = 'M') {
  if (!text) throw new Error('Chưa có nội dung.');
  try {
    const q = QRCode.create(text, { errorCorrectionLevel: level });
    return { size: q.modules.size, data: q.modules.data, version: q.version };
  } catch (e) {
    if (/too big|Too big|amount of data/i.test(e.message)) throw new Error('Nội dung quá dài cho một mã QR (thử mức sửa lỗi thấp hơn hoặc rút gọn).');
    throw e;
  }
}

const f = (n) => Math.round(n * 1000) / 1000;

/** Rounded rectangle path; r is clamped to half the side. */
function rrect(x, y, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  if (r <= 0) return `M${f(x)} ${f(y)}h${f(w)}v${f(h)}h${f(-w)}z`;
  return `M${f(x + r)} ${f(y)}h${f(w - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(r)}v${f(h - 2 * r)}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(r)}`
    + `h${f(-(w - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(-r)} ${f(-r)}v${f(-(h - 2 * r))}a${f(r)} ${f(r)} 0 0 1 ${f(r)} ${f(-r)}z`;
}

/** One module with only the corners that touch no neighbour rounded ("liquid" look). */
function liquid(x, y, up, right, down, left) {
  const r = 0.5;
  const tl = !up && !left ? r : 0;
  const tr = !up && !right ? r : 0;
  const br = !down && !right ? r : 0;
  const bl = !down && !left ? r : 0;
  let p = `M${x + tl} ${y}H${x + 1 - tr}`;
  if (tr) p += `A${r} ${r} 0 0 1 ${x + 1} ${y + tr}`;
  p += `V${y + 1 - br}`;
  if (br) p += `A${r} ${r} 0 0 1 ${x + 1 - br} ${y + 1}`;
  p += `H${x + bl}`;
  if (bl) p += `A${r} ${r} 0 0 1 ${x} ${y + 1 - bl}`;
  p += `V${y + tl}`;
  if (tl) p += `A${r} ${r} 0 0 1 ${x + tl} ${y}`;
  return p + 'z';
}

/** Finder pattern (7×7 ring + 3×3 center) at (x, y). */
function eyePath(x, y, style) {
  const [ro, ri, rc] = style === 'circle' ? [3.5, 2.5, 1.5] : style === 'rounded' ? [2.2, 1.4, 0.9] : [0, 0, 0];
  return { ring: rrect(x, y, 7, 7, ro) + rrect(x + 1, y + 1, 5, 5, ri), center: rrect(x + 2, y + 2, 3, 3, rc) };
}

/** Path of every dark module that `use(r, c)` accepts, in the given dot style, shifted by q. */
function dotsPath(n, use, dot, q) {
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (!use(r, c)) continue;
      const x = c + q;
      const y = r + q;
      if (dot === 'dots') d += `M${x + 0.08} ${y + 0.5}a.42 .42 0 1 0 .84 0a.42 .42 0 1 0 -.84 0z`;
      else if (dot === 'soft') d += rrect(x + 0.05, y + 0.05, 0.9, 0.9, 0.3);
      else if (dot === 'rounded') d += liquid(x, y, use(r - 1, c), use(r, c + 1), use(r + 1, c), use(r, c - 1));
      else {
        // Merge runs of squares into one rectangle (smaller file)
        let e = c;
        while (e + 1 < n && use(r, e + 1)) e++;
        d += `M${x} ${y}h${e - c + 1}v1h${-(e - c + 1)}z`;
        c = e;
      }
    }
  }
  return d;
}

const SAMPLE = ['11010', '01111', '10011', '11100', '01011'];

/** Small picture of a dot style (5×5 sample), for the style picker. */
export function dotSample(dot) {
  const on = (r, c) => SAMPLE[r]?.[c] === '1';
  return `<svg viewBox="-0.5 -0.5 6 6" aria-hidden="true"><path fill="currentColor" d="${dotsPath(5, on, dot, 0)}"/></svg>`;
}

/** Small picture of an eye style, for the style picker. */
export function eyeSample(eye) {
  const p = eyePath(0, 0, eye);
  return `<svg viewBox="-1 -1 9 9" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${p.ring}"/><path fill="currentColor" d="${p.center}"/></svg>`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * SVG text of the code. m: matrix(); st: style (DEFAULT_STYLE keys). Units: 1 = one module.
 * Returns { svg, width, height } (in modules).
 */
export function toSvg(m, st) {
  const s = { ...DEFAULT_STYLE, ...st };
  const n = m.size;
  const q = Math.max(0, Number(s.margin) || 0);
  const W = n + 2 * q;
  const labelH = s.label ? Math.max(4, n * 0.14) : 0;
  const H = W + labelH;
  const on = (r, c) => r >= 0 && c >= 0 && r < n && c < n && m.data[r * n + c] === 1;
  const inEye = (r, c) => (r < 7 && c < 7) || (r < 7 && c >= n - 7) || (r >= n - 7 && c < 7);

  // Logo: a centered square kept clear of modules (odd size so it sits on the grid center)
  let hole = null;
  if (s.logo) {
    let k = Math.round(n * Math.min(0.3, Math.max(0.1, Number(s.logoSize) || 0.22)));
    if (k % 2 !== n % 2) k++;
    const o = (n - k) / 2;
    hole = { o, k };
  }
  const inHole = (r, c) => hole && r >= hole.o - 0.5 && c >= hole.o - 0.5 && r < hole.o + hole.k + 0.5 && c < hole.o + hole.k + 0.5;

  const d = dotsPath(n, (r, c) => on(r, c) && !inEye(r, c) && !inHole(r, c), s.dot, q);

  const eyeColor = s.eyeColor || s.fg;
  let eyes = '';
  for (const [ex, ey] of [[q, q], [q + n - 7, q], [q, q + n - 7]]) {
    const p = eyePath(ex, ey, s.eye);
    eyes += `<path fill="${esc(eyeColor)}" fill-rule="evenodd" d="${p.ring}"/><path fill="${esc(eyeColor)}" d="${p.center}"/>`;
  }

  let logo = '';
  if (hole) {
    const x = q + hole.o;
    const y = q + hole.o;
    const pad = 0.6;
    logo = `<rect x="${f(x - pad)}" y="${f(y - pad)}" width="${f(hole.k + 2 * pad)}" height="${f(hole.k + 2 * pad)}" rx="1" fill="${s.transparent ? '#FFFFFF' : esc(s.bg)}"/>`
      + `<image href="${esc(s.logo)}" x="${x}" y="${y}" width="${hole.k}" height="${hole.k}" preserveAspectRatio="xMidYMid meet"/>`;
  }

  const label = s.label
    ? `<text x="${f(W / 2)}" y="${f(n + q + (q + labelH) * 0.62)}" text-anchor="middle" font-family="'Be Vietnam Pro',system-ui,-apple-system,'Segoe UI',Roboto,sans-serif" font-weight="600" font-size="${f(Math.min(labelH * 0.62, (W * 1.7) / Math.max(8, s.label.length)))}" fill="${esc(s.labelColor || s.fg)}">${esc(s.label)}</text>`
    : '';

  const bg = s.transparent ? '' : `<rect width="${W}" height="${f(H)}" fill="${esc(s.bg)}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${f(H)}" shape-rendering="${s.dot === 'square' ? 'crispEdges' : 'geometricPrecision'}">`
    + bg + `<path fill="${esc(s.fg)}" d="${d}"/>` + eyes + logo + label + '</svg>';
  return { svg, width: W, height: H };
}

/* ---------------- colors ---------------- */

function lum(hex) {
  const m = /^#?([\da-f]{6})$/i.exec(hex || '');
  if (!m) return null;
  const v = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

/** A warning when the colors make the code hard to scan, else ''. */
export function colorProblem(fg, bg, transparent) {
  const a = lum(fg);
  const b = transparent ? 1 : lum(bg);
  if (a === null || b === null) return '';
  if (a > b) return 'Màu mã sáng hơn màu nền: nhiều ứng dụng không quét được, nên dùng mã tối trên nền sáng.';
  const ratio = (b + 0.05) / (a + 0.05);
  if (ratio < 4) return `Độ tương phản thấp (${ratio.toFixed(1)}:1), mã có thể khó quét. Nên từ 4:1 trở lên.`;
  return '';
}
