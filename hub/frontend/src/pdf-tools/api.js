import { authFetch } from '../shared/auth.js';

const EXT = {
  'application/pdf': 'pdf', 'application/json': 'json', 'text/javascript': 'js', 'application/javascript': 'js', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'image/png': 'png', 'image/jpeg': 'jpg',
  'text/plain': 'txt', 'text/markdown': 'md', 'text/html': 'html', 'text/csv': 'csv', 'application/xml': 'xml', 'text/xml': 'xml',
  'application/epub+zip': 'epub', 'application/vnd.amazon.ebook': 'azw3',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
};
// Some Stirling endpoints refuse a PDF whose part is not sent as application/pdf (files picked without a type)
const TYPE = { pdf: 'application/pdf' };

/** The file as sent: extension in lower case (Stirling checks ".html" etc. case-sensitively), PDF typed as PDF. */
function asSent(f) {
  const m = /^(.*?)(\.[^.]+)?$/.exec(f.name);
  const ext = (m[2] || '').toLowerCase();
  const type = f.type || TYPE[ext.slice(1)] || 'application/octet-stream';
  return ext === m[2] && type === f.type ? f : new File([f], m[1] + ext, { type });
}

/** File name from Content-Disposition (filename*=UTF-8''… wins over filename="…"), or null. */
function nameFrom(header) {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8|utf-8)''([^;]+)/.exec(header);
  if (star) { try { return decodeURIComponent(star[1].trim().replace(/^"|"$/g, '')); } catch { /* bad encoding */ } }
  const plain = /filename\s*=\s*"?([^";]+)"?/.exec(header);
  return plain ? plain[1].trim() : null;
}

const base = (name) => name.replace(/\.[^.]+$/, '');

/**
 * Runs one tool on files (one request). values: the user's options. Returns { blob, name }.
 * Throws Error with a Vietnamese message.
 */
/** The multipart form sent to Stirling for one run, its endpoint and the result name without extension. */
function formOf(tool, files, values, extra = {}) {
  const fd = new FormData();
  for (const f of files) { const s = asSent(f); fd.append('fileInput', s, s.name); }
  // Extra files of a field (image, certificate, attachments) go as file parts, everything else as text
  const put = (k, v) => (Array.isArray(v) ? v : [v]).forEach((x) => (x instanceof Blob ? fd.append(k, x, x.name || k) : fd.append(k, String(x))));
  // path / fixed may depend on the options (one tool, several Stirling endpoints) or on the file
  const path = typeof tool.path === 'function' ? tool.path(values, files[0]) : tool.path;
  const fixed = typeof tool.fixed === 'function' ? tool.fixed(values, files[0]) : tool.fixed;
  for (const [k, v] of Object.entries({ ...fixed, ...extra })) put(k, v);
  for (const field of tool.fields) {
    const v = values[field.key];
    if (field.omit || (field.when && !field.when(values))) continue;
    // Checkboxes that are each a true/false parameter (e.g. preventPrinting)
    if (field.flags) { field.options.forEach(([k]) => put(k, String((v || []).includes(k)))); continue; }
    if (v === '' || v == null || (Array.isArray(v) && !v.length && field.type === 'file')) continue;
    put(field.key, field.send ? field.send(v) : v);
  }
  // Own Vietnamese name; the extension follows what the server sends (pdf, zip, png...)
  const stem = files.length === 1 || !tool.together ? base(files[0].name) : 'ket_qua';
  const suffix = typeof tool.suffix === 'function' ? tool.suffix(values) : tool.suffix;
  return { fd, path, name: `${stem}_${suffix}` };
}

export async function runTool(tool, files, values, extra = {}) {
  const { fd, path, name } = formOf(tool, files, values, extra);
  let resp;
  try {
    // Relative path: /pdf-tools/api/v1/... on the VPS (gateway), proxied to Stirling by vite when run locally
    resp = await authFetch('api/v1/' + path, { method: 'POST', body: fd });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }

  if (!resp.ok) {
    const s = resp.status;
    let msg;
    if (s === 401) msg = 'Phiên đăng nhập đã hết. Đăng nhập lại rồi thử.';
    else if (s === 413) msg = 'File quá lớn so với giới hạn của máy chủ.';
    else if (s === 429) msg = 'Bạn thao tác hơi nhanh, đợi vài giây rồi thử lại.';
    else if (s === 502 || s === 503 || s === 504) msg = 'Máy xử lý file đang tạm ngừng hoặc xử lý quá lâu. Thử lại sau ít phút.';
    else msg = 'Không xử lý được file này' + (tool.failHint ? '. ' + tool.failHint : '.') + ` (mã ${s})`;
    throw new Error(msg);
  }

  if (resp.status === 204) throw new Error(tool.emptyHint || 'Không có gì để xuất từ file này.');
  const blob = await resp.blob();
  const type = (blob.type || '').split(';')[0];
  const server = nameFrom(resp.headers.get('Content-Disposition'));
  const ext = EXT[type] || (server && /\.([a-z0-9]{2,4})$/i.exec(server)?.[1].toLowerCase()) || 'pdf';
  return { blob, name: `${name}.${ext}` };
}

/* ---------- background jobs and "File của tôi" (verified accounts, file-transfer service) ---------- */

const FT = '/file-transfer/';
const ftFetch = (url, opts) => authFetch(FT + url, opts);

async function ftJson(resp) {
  if (resp.ok) return resp.status === 204 ? null : resp.json();
  let message = null;
  try { message = (await resp.json()).message; } catch { /* nginx may return HTML */ }
  const s = resp.status;
  if (s === 401) message = 'Phiên đăng nhập đã hết. Đăng nhập lại rồi thử.';
  else if (s === 403) message = 'Chỉ tài khoản đã xác minh mới dùng được File của tôi.';
  else if (s === 413) message = message && /quota/i.test(message) ? 'Vượt hạn mức lưu trữ của bạn. Xoá bớt file trong File của tôi.' : 'File quá lớn để chạy nền.';
  else if (s === 429) message = message && /already have/i.test(message) ? 'Bạn đang có nhiều việc chạy nền quá, đợi một việc xong rồi gửi tiếp.' : 'Bạn thao tác hơi nhanh, đợi vài giây rồi thử lại.';
  else if (s === 503) message = 'Máy chủ đang bận hoặc chưa bật chạy nền. Thử lại sau ít phút.';
  throw new Error(message || `Máy chủ báo lỗi (mã ${s}).`);
}

/** Settings of the file-transfer service: { storage: { enabled, maxRetentionMinutes }, jobs: { enabled, maxInputBytes } }. */
export const ftConfig = () => fetch(FT + 'api/config').then(ftJson);

/**
 * Sends one run as a background job: the server runs it on Stirling and saves the result in "File của tôi" for
 * retentionMinutes. Returns the job { id, status, waiting… }.
 */
export async function startJob(tool, files, values, extra, retentionMinutes) {
  const { fd, path, name } = formOf(tool, files, values, extra);
  const q = new URLSearchParams({ path, tool: tool.name, name, retentionMinutes: String(retentionMinutes) });
  let resp;
  try {
    resp = await ftFetch('api/jobs?' + q, { method: 'POST', body: fd });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }
  return ftJson(resp);
}

export const getJob = (id) => ftFetch(`api/jobs/${id}`).then(ftJson);
export const listJobs = () => ftFetch('api/jobs').then(ftJson);
export const dismissJob = (id) => ftFetch(`api/jobs/${id}`, { method: 'DELETE' }).then(ftJson);

/** Saves a result made here into "File của tôi" (uploaded straight to R2 in parts). onProgress(bytes). */
export async function saveToMyFiles(blob, name, retentionMinutes, onProgress) {
  const { Cloud } = await import('../file-transfer/cloud.js');
  const file = blob instanceof File && blob.name === name ? blob : new File([blob], name, { type: blob.type || 'application/octet-stream' });
  return new Cloud({ fetch: ftFetch }).upload(file, { kind: 'KEEP', retentionMinutes, onProgress });
}

/** Opens "File của tôi" (the My file tab of File transfer). */
export function openMyFiles() {
  try { localStorage.setItem('ft-tab', 'my'); } catch { /* private mode */ }
  window.open(FT, '_blank', 'noopener');
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
