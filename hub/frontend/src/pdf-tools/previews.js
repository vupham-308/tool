// Live previews of server tools, drawn in the browser over the page thumbnails and the big view (tool.paint of
// tools.js). Each returns paint(ctx, k, w, h, info) of PageImage: ctx = canvas with the page already drawn,
// k = canvas px per point, w x h = page shown in points, info = { page (pdf.js), vp (viewport, scale 1), n, live() }.
// Close to what Stirling makes, not exact: the real file comes from the server.

const hexRgb = (h) => {
  const n = parseInt(String(h || '#000').slice(1), 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * "Đóng dấu chữ" (security/add-watermark): the text tiled over the page from the bottom-left corner, every tile
 * turned by `rotation`, spaced 50 pt (widthSpacer/heightSpacer of tools.js).
 */
export function watermarkPaint(v) {
  const text = v.watermarkText.trim();
  if (!text) return null;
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

const HIGH = {
  WHITE_TEXT_ON_BLACK: ['#ffffff', '#000000'],
  BLACK_TEXT_ON_WHITE: ['#000000', '#ffffff'],
  YELLOW_TEXT_ON_BLACK: ['#ffff00', '#000000'],
  GREEN_TEXT_ON_BLACK: ['#00ff00', '#000000'],
};

/** "Đổi màu" (misc/replace-invert-pdf): every pixel of the drawn page recoloured. */
export function colorsPaint(v) {
  const mode = v.replaceAndInvertOption;
  const pair = mode === 'HIGH_CONTRAST_COLOR' ? HIGH[v.highContrastColorCombination] || HIGH.WHITE_TEXT_ON_BLACK
    : mode === 'CUSTOM_COLOR' ? [v.textColor, v.backGroundColor] : null;
  const [fg, bg] = pair ? pair.map(hexRgb) : [];
  return (ctx) => {
    const { width, height } = ctx.canvas;
    const img = ctx.getImageData(0, 0, width, height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i];
      const g = d[i + 1];
      const b = d[i + 2];
      if (mode === 'FULL_INVERSION') { d[i] = 255 - r; d[i + 1] = 255 - g; d[i + 2] = 255 - b; continue; }
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      if (!pair) { d[i] = d[i + 1] = d[i + 2] = l; continue; }
      // dark = text colour, light = background, in between mixed (smooth letter edges)
      const t = l / 255;
      d[i] = fg[0] + (bg[0] - fg[0]) * t;
      d[i + 1] = fg[1] + (bg[1] - fg[1]) * t;
      d[i + 2] = fg[2] + (bg[2] - fg[2]) * t;
    }
    ctx.putImageData(img, 0, 0);
  };
}

const TILT = { none: 0, slight: 1, moderate: 2.5, severe: 5 }; // degrees
const BLUR = { high: 0, medium: 0.6, low: 1.2 };              // px of a ~600 px wide page
const NOISE = { high: 0.004, medium: 0.01, low: 0.02 };        // share of pixels speckled

/** "Giả lập bản scan" (misc/scanner-effect): page tilted a little, grey or yellowish paper, blur and speckles. */
export function scannerPaint(v) {
  return (ctx, k, w, h, info) => {
    const c = ctx.canvas;
    const copy = document.createElement('canvas');
    copy.width = c.width;
    copy.height = c.height;
    copy.getContext('2d').drawImage(c, 0, 0);
    const n = info?.n || 1;
    const s = c.width / 600; // effects sized for the canvas, the same on a thumbnail and in the big view
    const paper = v.yellowish === 'true' ? '#f3ead0' : '#ffffff';
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, c.width, c.height);
    const f = [];
    if (v.colorspace === 'grayscale') f.push('grayscale(1)');
    if (BLUR[v.quality]) f.push(`blur(${BLUR[v.quality] * s}px)`);
    f.push('contrast(1.08)');
    ctx.filter = f.join(' ');
    if (v.yellowish === 'true') ctx.globalCompositeOperation = 'multiply';
    // same tilt for a page every time it is drawn, alternating left and right
    const deg = (TILT[v.rotation] || 0) * (n % 2 ? 1 : -0.7);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((deg * Math.PI) / 180);
    const m = 0.965; // white border of the scan
    ctx.drawImage(copy, (-c.width * m) / 2, (-c.height * m) / 2, c.width * m, c.height * m);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'source-over';
    // speckles, from a seed of the page number (no flicker on redraw)
    let seed = n * 9301 + 49297;
    const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const count = Math.round(c.width * c.height * (NOISE[v.quality] || 0.004) / (s * s * 4));
    ctx.fillStyle = 'rgba(60,60,60,.35)';
    for (let i = 0; i < count; i++) ctx.fillRect(rnd() * c.width, rnd() * c.height, s, s);
  };
}

// Text of a pdf.js page with where each letter comes from, read once per page
const texts = new WeakMap();
async function textOf(page) {
  if (!texts.has(page)) {
    texts.set(page, page.getTextContent().then(({ items }) => {
      let str = '';
      const at = []; // letter index -> [item, index in item]
      for (const it of items) {
        if (typeof it.str !== 'string') continue;
        for (let i = 0; i < it.str.length; i++) at.push([it, i]);
        str += it.str;
        if (it.hasEOL) { str += ' '; at.push(null); }
      }
      return { str, at };
    }));
  }
  return texts.get(page);
}

/**
 * "Tự bôi đen" (security/auto-redact): the same patterns as sent to Stirling, searched in the text pdf.js reads,
 * boxes filled with the cover colour. list = patterns, one per line (Java regex, mostly the same in JavaScript).
 */
export function redactPaint(v, list) {
  if (!list) return null;
  const res = list.split('\n').map((p) => {
    try {
      return new RegExp(v.wholeWordSearch === 'true' ? `\\b(?:${p})\\b` : p, v.caseSensitive === 'true' ? 'gu' : 'giu');
    } catch { return null; }
  }).filter(Boolean);
  const color = v.redactColor || '#000000';
  return async (ctx, k, w, h, info) => {
    if (!info?.page) return;
    const { str, at } = await textOf(info.page);
    if (!info.live()) return; // drawn again meanwhile
    ctx.fillStyle = color;
    for (const re of res) {
      re.lastIndex = 0;
      for (const m of str.matchAll(re)) {
        if (!m[0]) continue;
        // one box per piece of text the match covers
        const parts = new Map();
        for (let i = m.index; i < m.index + m[0].length; i++) {
          const a = at[i];
          if (!a) continue;
          const [it, j] = a;
          const p = parts.get(it) || [j, j];
          parts.set(it, [Math.min(p[0], j), Math.max(p[1], j)]);
        }
        for (const [it, [a, b]] of parts) {
          const [, , c, d, x, y] = it.transform;
          const fh = Math.hypot(c, d) || it.height || 10;
          // where the letters start and end: share of the piece's width, measured with a similar font
          ctx.font = `100px ${/serif/i.test(it.fontName) && !/sans/i.test(it.fontName) ? 'serif' : 'Arial, sans-serif'}`;
          const all = ctx.measureText(it.str).width || 1;
          const x0 = x + (it.width * ctx.measureText(it.str.slice(0, a)).width) / all;
          const x1 = x + (it.width * ctx.measureText(it.str.slice(0, b + 1)).width) / all;
          const [p0, q0, p1, q1] = info.vp.convertToViewportRectangle([x0, y - fh * 0.22, x1, y + fh * 0.9]);
          ctx.fillRect(Math.min(p0, p1) * k, Math.min(q0, q1) * k, Math.abs(p1 - p0) * k, Math.abs(q1 - q0) * k);
        }
      }
    }
  };
}
