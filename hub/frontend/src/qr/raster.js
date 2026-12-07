// SVG -> PNG on a canvas, scan check (jsQR, loaded only when needed), ZIP of many codes. Browser only.
import { buildZip, CRC_INIT, crc32Final, crc32Update } from '../file-transfer/transfer/zip.js';

/** Draws the SVG text on a canvas `px` wide. */
export async function toCanvas(svg, width, height, px) {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise((ok, fail) => { img.onload = ok; img.onerror = () => fail(new Error('Không vẽ được ảnh (logo hỏng?).')); img.src = url; });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(px);
    canvas.height = Math.round((px * height) / width);
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const toPng = async (svg, w, h, px) => {
  const c = await toCanvas(svg, w, h, px);
  return new Promise((ok) => c.toBlob(ok, 'image/png'));
};

/**
 * Reads the code back like a phone would: returns the decoded text, or null when it cannot be read.
 * Drawn on white (a transparent background reads as black otherwise).
 */
export async function scan(svg, w, h) {
  const { default: jsQR } = await import('jsqr');
  const px = Math.min(1200, Math.max(400, w * 8));
  const c = await toCanvas(svg, w, h, px);
  const flat = document.createElement('canvas');
  flat.width = c.width;
  flat.height = c.height;
  const ctx = flat.getContext('2d', { willReadFrequently: true });
  // Sharp first; then slightly blurred like a phone camera sees it (separate dots merge, as they do for real scanners)
  for (const blur of [0, 0.3]) {
    ctx.filter = 'none';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, flat.width, flat.height);
    ctx.filter = blur ? `blur(${(px / w) * blur}px)` : 'none';
    ctx.drawImage(c, 0, 0);
    const img = ctx.getImageData(0, 0, flat.width, flat.height);
    const r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
    if (r) return r.data;
  }
  return null;
}

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** [{ name, blob }] -> one .zip Blob. */
export async function zip(files) {
  const withCrc = await Promise.all(files.map(async (x) => ({
    ...x, crc: crc32Final(crc32Update(CRC_INIT, new Uint8Array(await x.blob.arrayBuffer()))),
  })));
  return buildZip(withCrc);
}

/** Prints just the code (hidden iframe, so the page itself is not printed). */
export function printSvg(svg, caption = '') {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
  document.body.appendChild(frame);
  const doc = frame.contentDocument;
  doc.open();
  doc.write(`<!doctype html><title>${caption.replace(/</g, '&lt;') || 'QR'}</title><style>@page{margin:15mm}html,body{margin:0;height:100%}
    body{display:grid;place-items:center}svg{width:80mm;height:auto}</style>${svg}`);
  doc.close();
  frame.contentWindow.focus();
  setTimeout(() => {
    frame.contentWindow.print();
    setTimeout(() => frame.remove(), 1000);
  }, 150);
}
