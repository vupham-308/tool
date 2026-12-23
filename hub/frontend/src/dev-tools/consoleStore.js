// "My console": console commands saved to the account, each one a .txt file in "File của tôi" (file-transfer's R2
// storage). That storage is for verified accounts only (VERIFIED_USER / ADMIN), checked by file-transfer itself.
//
// File name: "hdn-console__<kind>__<name>.txt" (kind: code | poll), so the list needs no download.
// Content: a header of "// @key value" lines, then the code; a "Gọi API lặp" item also carries its form as JSON
// in a closing comment, to open it again in that tab:
//   // @hdn-console 1
//   // @name Đặt hàng hasaki
//   // @kind poll
//   // @match https://hasaki.vn/*
//   // @desc Gọi shipment mỗi 10 giây
//   // @saved 2026-12-13T04:10:00.000Z
//   <code>
//   /* @hdn-poll {"config":{…},"reqText":"…","webhookUrl":"…"} */
// Console files have no expiry; old expiring files are re-uploaded under the permanent console/ prefix on open.

import { authFetch, readAuth } from '../shared/auth.js';

export const PREFIX = 'hdn-console__';
export const KINDS = { code: 'Lệnh', poll: 'Gọi API lặp' };
const VERIFIED = ['VERIFIED_USER', 'ADMIN'];
const FT = '/file-transfer/';

/** 'out' (signed out) | 'basic' (signed in, not verified) | 'verified'. */
export function access(auth = readAuth()) {
  if (!auth?.user) return 'out';
  return VERIFIED.includes(auth.user.role) ? 'verified' : 'basic';
}

/* ---------- file name and content ---------- */

const cleanName = (s) => String(s || '').replace(/[\p{Cc}/\\]+/gu, ' ').replace(/__+/g, '_').replace(/\s+/g, ' ').trim();

/** File name of an item: prefix, kind, name (at most ~200 characters, the server keeps 255). */
export function fileName({ kind, name }) {
  const k = kind === 'poll' ? 'poll' : 'code';
  return PREFIX + k + '__' + (cleanName(name).slice(0, 200) || 'khong-ten') + '.txt';
}

/** { kind, name } from a file name, or null when the file is not a My console item. */
export function fromFileName(file) {
  const m = /^hdn-console__(code|poll)__(.*)\.txt$/s.exec(file || '');
  return m ? { kind: m[1], name: m[2] } : null;
}

const HEADER = ['name', 'kind', 'match', 'desc', 'saved'];

/** The .txt content of an item { name, kind, match, desc, code, poll }. */
export function toText(item, savedAt = new Date()) {
  const one = (v) => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
  const head = ['// @hdn-console 1'];
  const values = { ...item, kind: item.kind === 'poll' ? 'poll' : 'code', saved: savedAt.toISOString() };
  for (const k of HEADER) if (one(values[k])) head.push(`// @${k} ${one(values[k])}`);
  let text = head.join('\n') + '\n' + String(item.code ?? '').replace(/\s+$/, '') + '\n';
  // "*/" inside the JSON would end the comment early: "\/" is the same character in JSON
  if (item.poll) text += '/* @hdn-poll ' + JSON.stringify(item.poll).replace(/\*\//g, '*\\/') + ' */\n';
  return text;
}

/** Reads a .txt made by toText (or any text: it all becomes code). */
export function parseText(text) {
  const out = { name: '', kind: 'code', match: '', desc: '', saved: '', code: '', poll: null };
  let rest = String(text ?? '').replace(/\r\n/g, '\n');
  if (rest.startsWith('// @hdn-console')) {
    const lines = rest.split('\n');
    let i = 1;
    for (; i < lines.length; i++) {
      const m = /^\/\/ @(\w+) ?(.*)$/.exec(lines[i]);
      if (!m || !HEADER.includes(m[1])) break;
      out[m[1]] = m[2];
    }
    rest = lines.slice(i).join('\n');
  }
  const poll = /\n?\/\* @hdn-poll (.*) \*\/\n?$/s.exec(rest);
  if (poll) {
    try { out.poll = JSON.parse(poll[1]); rest = rest.slice(0, poll.index); } catch { /* keep it as code */ }
  }
  out.kind = out.kind === 'poll' ? 'poll' : 'code';
  out.code = rest.replace(/\n+$/, '');
  return out;
}

/* ---------- file-transfer API ---------- */

async function json(resp) {
  if (resp.ok) return resp.status === 204 ? null : resp.json();
  let message = null;
  try { message = (await resp.json()).message; } catch { /* nginx may return HTML */ }
  const s = resp.status;
  if (s === 401) message = 'Phiên đăng nhập đã hết. Đăng nhập lại rồi thử.';
  else if (s === 403) message = 'Chỉ tài khoản đã xác minh mới dùng được My console.';
  else if (s === 413) message = 'Vượt hạn mức lưu trữ của bạn. Xoá bớt file trong File của tôi (Chuyển file).';
  else if (s === 429) message = 'Bạn thao tác hơi nhanh, đợi vài giây rồi thử lại.';
  else if (s === 503) message = 'Kho lưu trữ chưa bật hoặc máy chủ đang bận. Thử lại sau.';
  const err = new Error(message || `Máy chủ báo lỗi (mã ${s}).`);
  err.status = s;
  throw err;
}

const ft = (url, opts) => authFetch(FT + url, opts).catch(() => { throw new Error('Không kết nối được máy chủ. Kiểm tra mạng rồi thử lại.'); });

/** My console items of the account, newest first: [{ id, name, kind, size, savedAt, expiresAt, token }]. */
export async function listItems() {
  const res = await ft('api/files?sourceFeature=MY_CONSOLE').then(json);
  const files = Array.isArray(res) ? res : res?.files || res?.items || [];
  return files
    .filter((f) => f.status !== 'DELETED' && f.status !== 'UPLOADING' && fromFileName(f.name))
    .map((f) => ({ id: f.id, ...fromFileName(f.name), size: f.size, savedAt: f.createdAt, expiresAt: f.expiresAt, token: f.shareToken }))
    .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)));
}

/** Text of an item (through the download link: a signed R2 URL, R2 allows GET from the site). */
export async function readItem(item) {
  let resp;
  try {
    resp = await fetch(FT + 'api/files/s/' + encodeURIComponent(item.token) + '/download');
  } catch {
    throw new Error('Không tải được nội dung (mạng, hoặc CORS của kho chưa cho GET).');
  }
  if (!resp.ok) await json(resp);
  return parseText(await resp.text());
}

/** Saves an item as a new .txt file; the old file (replacing) is deleted after the new one is stored. */
export async function saveItem(item, replacing) {
  const { Cloud } = await import('../file-transfer/cloud.js');
  const text = toText(item);
  const file = new File([text], fileName(item), { type: 'text/plain' });
  const saved = await new Cloud({ fetch: ft }).upload(file, { kind: 'KEEP', sourceFeature: 'MY_CONSOLE' });
  if (replacing) await removeItem(replacing).catch(() => {});
  return saved;
}

export const removeItem = (id) => ft('api/files/' + id, { method: 'DELETE' }).then(json);

/** Move legacy expiring files to permanent storage, preserving their exact text. Only delete the old
 * file after the new upload is ready and confirms no expiry. A failed migration remains retryable. */
let upgrading = null;
export function upgradeLegacyItems(items) {
  if (upgrading) return upgrading;
  upgrading = (async () => {
    const { Cloud } = await import('../file-transfer/cloud.js');
    let changed = false;
    for (const item of items.filter((i) => i.expiresAt)) {
      const response = await fetch(FT + 'api/files/s/' + encodeURIComponent(item.token) + '/download');
      if (!response.ok) await json(response);
      const file = new File([await response.text()], fileName(item), { type: 'text/plain' });
      const saved = await new Cloud({ fetch: ft }).upload(file, { kind: 'KEEP', sourceFeature: 'MY_CONSOLE' });
      if (!saved || saved.expiresAt != null) throw new Error('Máy chủ chưa hỗ trợ lưu My Console không thời hạn.');
      await removeItem(item.id);
      changed = true;
    }
    return changed;
  })().finally(() => { upgrading = null; });
  return upgrading;
}

/* ---------- between tabs: open a saved "Gọi API lặp" item in that tab ---------- */

let pending = null;
export const OPEN_POLL = 'dev-tools:open-poll';
export const SAVED = 'dev-tools:console-saved';

/** payload: { config, reqText, webhookUrl }. The poll tab takes it on mount or on the event. */
export function openInPoll(payload) {
  pending = payload;
  window.dispatchEvent(new CustomEvent(OPEN_POLL));
  location.hash = '#poll';
}
export function takePendingPoll() {
  const p = pending;
  pending = null;
  return p;
}
