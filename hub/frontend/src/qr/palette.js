// Colors taken from the logo, turned into color pairs that still scan (dark code on a light background).
// Pure (works on raw RGBA pixels): tested in test/qr.test.js. Reading the image is done by logoPixels (browser only).

const hex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

function lum([r, g, b]) {
  const v = [r, g, b].map((c) => c / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}
export const contrast = (a, b) => {
  const [x, y] = [lum(rgb(a)), lum(rgb(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const saturation = ([r, g, b]) => { const mx = Math.max(r, g, b); const mn = Math.min(r, g, b); return mx ? (mx - mn) / mx : 0; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Main colors of an image: pixels grouped in coarse buckets, the biggest groups first (colorful ones favored over
 * grey / white / black), similar colors merged. pixels: RGBA bytes. Returns up to `max` hex colors.
 */
export function dominantColors(pixels, max = 5) {
  const buckets = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] < 128) continue;   // transparent
    const r = pixels[i]; const g = pixels[i + 1]; const b = pixels[i + 2];
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    const e = buckets.get(key) || buckets.set(key, { n: 0, r: 0, g: 0, b: 0 }).get(key);
    e.n++; e.r += r; e.g += g; e.b += b;
  }
  const groups = [...buckets.values()].map((e) => {
    const c = [e.r / e.n, e.g / e.n, e.b / e.n];
    const l = lum(c);
    // Near white / near black backgrounds are rarely "the brand color"
    const weight = e.n * (0.35 + saturation(c)) * (l > 0.92 || l < 0.03 ? 0.25 : 1);
    return { c, n: e.n, weight };
  }).sort((a, b) => b.weight - a.weight);
  // Edge pixels (anti-aliasing) make many tiny in-between colors: keep colors covering at least 3% of the logo
  const total = groups.reduce((t, g) => t + g.n, 0);
  const out = [];
  for (const g of groups) {
    if (g.n < total * 0.03) continue;
    const same = out.find((o) => dist(o.c, g.c) < 48);
    if (same) continue;
    out.push(g);
    if (out.length >= max) break;
  }
  return out.map((o) => hex(...o.c));
}

/** Darkens (or lightens) a color step by step until it reaches `ratio` against `against`. */
export function withContrast(color, against, ratio) {
  let c = rgb(color);
  const dark = lum(rgb(against)) > 0.4;
  for (let i = 0; i < 40 && contrast(hex(...c), against) < ratio; i++) {
    c = dark ? c.map((v) => v * 0.9) : c.map((v) => v + (255 - v) * 0.12);
  }
  return hex(...c);
}

/** Very light version of a color (background tint). */
export const tint = (color, amount = 0.9) => hex(...rgb(color).map((v) => v + (255 - v) * amount));

const INK = '#1A1F35';
const WHITE = '#FFFFFF';

/**
 * Color pairs for the code from the logo colors: { fg, bg, eyeColor, name }. Every pair keeps at least 4.5:1 contrast
 * (dark code on light background), so it scans.
 */
export function suggestions(colors) {
  const out = [];
  const add = (s) => {
    if (out.some((o) => o.fg === s.fg && o.bg === s.bg && o.eyeColor === s.eyeColor)) return;
    out.push(s);
  };
  if (!colors.length) return out;
  const deep = colors.map((c) => withContrast(c, WHITE, 4.5));
  add({ fg: deep[0], bg: WHITE, eyeColor: '', name: 'Màu logo trên nền trắng' });
  add({ fg: INK, bg: WHITE, eyeColor: deep[0], name: 'Mã tối, ô góc màu logo' });
  const bg = tint(colors[0], 0.9);
  add({ fg: withContrast(colors[0], bg, 4.5), bg, eyeColor: '', name: 'Màu logo trên nền nhạt cùng tông' });
  // Two brand colors: code in one, corners in the other
  if (deep[1] && deep[1] !== deep[0]) add({ fg: deep[1], bg: WHITE, eyeColor: deep[0], name: 'Hai màu logo' });
  deep.slice(1).forEach((c) => add({ fg: c, bg: WHITE, eyeColor: '', name: 'Màu logo trên nền trắng' }));
  return out.slice(0, 6);
}

/** RGBA pixels of an image (data URL), drawn small. Browser only. */
export async function logoPixels(src, size = 64) {
  const img = new Image();
  await new Promise((ok, fail) => { img.onload = ok; img.onerror = fail; img.src = src; });
  const k = size / Math.max(img.width || size, img.height || size);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round((img.width || size) * k));
  c.height = Math.max(1, Math.round((img.height || size) * k));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return ctx.getImageData(0, 0, c.width, c.height).data;
}
