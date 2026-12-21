const dec = (n, d) => n.toFixed(d).replace('.', ',');

export function fmtBytes(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  if (n < 1024 ** 3) return `${dec(n / 1024 / 1024, n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${dec(n / 1024 ** 3, 2)} GB`;
}

export const fmtSpeed = (bytesPerSec) => `${fmtBytes(Math.max(0, Math.round(bytesPerSec)))}/s`;

export const fmtCode = (code) => (code ? `${code.slice(0, 3)} ${code.slice(3)}` : '');

export function zipName(d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  return `file-transfer-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.zip`;
}

/** Remaining time in Vietnamese: "còn 4 phút", "còn 2 giờ 5 phút", "còn 6 ngày" */
export function fmtRemaining(iso, now = Date.now()) {
  if (iso == null) return 'không thời hạn';
  const ms = new Date(iso).getTime() - now;
  if (!Number.isFinite(ms)) return '';
  if (ms <= 0) return 'đã hết hạn';
  const m = Math.ceil(ms / 60000);
  if (m < 60) return `còn ${m} phút`;
  const h = Math.floor(m / 60);
  if (h < 48) return `còn ${h} giờ${m % 60 ? ` ${m % 60} phút` : ''}`;
  return `còn ${Math.floor(h / 24)} ngày`;
}

export function fmtDateTime(iso) {
  if (iso == null) return 'không thời hạn';
  const d = new Date(iso);
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
}

/** Minutes -> "90 ngày", "3 giờ", "45 phút" (days / hours / minutes) */
export function fmtMinutes(min) {
  if (min % 1440 === 0) return `${min / 1440} ngày`;
  if (min % 60 === 0) return `${min / 60} giờ`;
  return `${min} phút`;
}

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/bmp': 'bmp', 'image/svg+xml': 'svg', 'image/avif': 'avif' };

/**
 * Files from the clipboard. A screenshot always comes as "image.png" (or with no name), so those get a dated name:
 * "anh-dan-20261208-153012.png", then "-2", "-3"… when several are pasted together. Real file names are kept.
 */
export function namePasted(list, d = new Date()) {
  const p = (x) => String(x).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  let n = 0;
  return [...list].map((f) => {
    if (f.name && !/^image\.\w+$/i.test(f.name)) return f;
    n += 1;
    const ext = EXT[f.type] || f.name?.split('.').pop() || 'bin';
    return new File([f], `anh-dan-${stamp}${n > 1 ? '-' + n : ''}.${ext}`, { type: f.type, lastModified: f.lastModified || d.getTime() });
  });
}
