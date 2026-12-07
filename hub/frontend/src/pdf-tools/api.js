import { authFetch } from '../shared/auth.js';

const EXT = { 'application/pdf': 'pdf', 'application/zip': 'zip', 'application/x-zip-compressed': 'zip', 'image/png': 'png', 'image/jpeg': 'jpg' };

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
export async function runTool(tool, files, values, extra = {}) {
  const fd = new FormData();
  for (const f of files) fd.append('fileInput', f, f.name);
  const put = (k, v) => (Array.isArray(v) ? v : [v]).forEach((x) => fd.append(k, String(x)));
  for (const [k, v] of Object.entries({ ...tool.fixed, ...extra })) put(k, v);
  for (const field of tool.fields) {
    const v = values[field.key];
    if (v === '' || v == null) continue;
    put(field.key, field.send ? field.send(v) : v);
  }

  let resp;
  try {
    // Relative path: /pdf-tools/api/v1/... on the VPS (gateway), proxied to Stirling by vite when run locally
    resp = await authFetch('api/v1/' + tool.path, { method: 'POST', body: fd });
  } catch {
    throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.');
  }

  if (!resp.ok) {
    const s = resp.status;
    let msg;
    if (s === 401) msg = 'Phiên đăng nhập đã hết. Đăng nhập lại rồi thử.';
    else if (s === 413) msg = 'File quá lớn so với giới hạn của máy chủ.';
    else if (s === 429) msg = 'Bạn thao tác hơi nhanh, đợi vài giây rồi thử lại.';
    else if (s === 502 || s === 503 || s === 504) msg = 'Công cụ PDF đang tạm ngừng hoặc xử lý quá lâu. Thử lại sau ít phút.';
    else msg = 'Không xử lý được file này' + (tool.failHint ? '. ' + tool.failHint : '.') + ` (mã ${s})`;
    throw new Error(msg);
  }

  const blob = await resp.blob();
  const type = (blob.type || '').split(';')[0];
  // Own Vietnamese name; the extension follows what the server sent (pdf, zip, png...)
  const server = nameFrom(resp.headers.get('Content-Disposition'));
  const ext = EXT[type] || (server && /\.([a-z0-9]{2,4})$/i.exec(server)?.[1].toLowerCase()) || 'pdf';
  const stem = files.length === 1 || !tool.together ? base(files[0].name) : 'ket_qua';
  return { blob, name: `${stem}_${tool.suffix}.${ext}` };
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
