import qrcode from 'qrcode-generator';

// "Con dấu, mã QR": what is shared by the stamping (pdfOps.js) and the view where the user places it (Place.jsx).

// Text in UTF-8 (Vietnamese, links); the library's own encoding keeps only the low byte of each letter
qrcode.stringToBytes = (s) => [...new TextEncoder().encode(s)];

/** QR code of text as an SVG path of its dark squares, 1 unit per square, plus a 2-square quiet zone: { n, d }. */
export function qrPath(text) {
  const q = qrcode(0, 'M');
  q.addData(text || ' ', 'Byte');
  q.make();
  const m = q.getModuleCount();
  let d = '';
  for (let r = 0; r < m; r++) {
    for (let c = 0; c < m; c++) {
      if (!q.isDark(r, c)) continue;
      let e = c; // one rectangle per run of dark squares on the row
      while (e + 1 < m && q.isDark(r, e + 1)) e++;
      d += `M${c + 2} ${r + 2}h${e - c + 1}v1h${-(e - c + 1)}z`;
      c = e;
    }
  }
  return { n: m + 4, d };
}

const DATE = () => new Date().toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** Stamp text of page n (1-based) of total pages: {currentPage}, {totalPage}, {date} replaced. */
export const stampText = (t, n, total) => (t || '')
  .replaceAll('{currentPage}', String(n)).replaceAll('{totalPage}', String(total)).replaceAll('{date}', DATE());

/** "x:0.5,y:0.1;x:0.2,y:0.8" -> [{ x, y }] (centres, fractions of the page shown from its bottom-left), or null. */
export const spotsOf = (v) => {
  const all = String(v || '').split(';').map((s) => /^x:([\d.]+),y:([\d.]+)$/.exec(s)).filter(Boolean);
  return all.length ? all.map((m) => ({ x: Number(m[1]), y: Number(m[2]) })) : null;
};
export const spotsText = (list) => list.map((p) => `x:${p.x.toFixed(4)},y:${p.y.toFixed(4)}`).join(';');

/** Centre of a corner spot (tl … br) for a stamp of visual size w x h on a W x H page, m from the edges. */
export function cornerAt(code, W, H, w, h, m) {
  const x = code[1] === 'l' ? m + w / 2 : code[1] === 'r' ? W - m - w / 2 : W / 2;
  const y = code[0] === 'b' ? m + h / 2 : code[0] === 't' ? H - m - h / 2 : H / 2;
  return { x: x / W, y: y / H };
}
