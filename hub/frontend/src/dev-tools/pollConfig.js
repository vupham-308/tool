// The "Gọi API lặp" form as one plain object (config), its defaults, ready-made presets,
// and conversions: config → buildSnippet options, saved profiles, share links without secrets.

import { GUARD_DEFAULTS, MEDIA_DEFAULTS, parseRequest } from './pollSnippet.js';

export const CONFIG_DEFAULTS = {
  target: 'api', name: 'api', every: 10, everyUnit: 's', jitter: 0, timeout: 0, maxRuns: 0, mode: 'all', onMatch: 'stop',
  streak: 1, cooldown: 0, hoursFrom: '', hoursTo: '', startAt: '', countFar: 30, countNear: 10,
  watchDom: true, background: true, panel: true, persist: false, output: 'console', match: '', minify: false,
  guardAuth: GUARD_DEFAULTS.auth, guardErrors: GUARD_DEFAULTS.errors, guardMissing: GUARD_DEFAULTS.missing,
  desktop: true, sound: true, title: true, webhookKind: '', message: '', click: '', save: '',
  keepLog: false, logFormat: 'csv', autoSave: true, onEach: '', onMatchCode: '',
  media: { ...MEDIA_DEFAULTS },
  conds: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
  records: [],
  steps: [],
};

const ROW_KEYS = ['source', 'path', 'pick', 'attr', 'expr', 'op', 'value', 'quant', 'quantN', 'label', 'name'];
const cleanRow = (c) => Object.fromEntries(ROW_KEYS.filter((k) => c?.[k] !== undefined && c[k] !== '').map((k) => [k, c[k]]));

/** Fills missing keys with defaults and drops unknown ones, so old or hand-edited configs still load. */
export function normalizeConfig(c = {}) {
  const out = { ...CONFIG_DEFAULTS };
  for (const k of Object.keys(CONFIG_DEFAULTS)) if (c[k] !== undefined && typeof c[k] === typeof CONFIG_DEFAULTS[k]) out[k] = c[k];
  out.media = { ...MEDIA_DEFAULTS, ...(c.media && typeof c.media === 'object' ? c.media : {}) };
  out.conds = Array.isArray(c.conds) ? c.conds.map(cleanRow) : CONFIG_DEFAULTS.conds;
  out.records = Array.isArray(c.records) ? c.records.map(cleanRow) : [];
  out.steps = Array.isArray(c.steps) ? c.steps.map((s) => ({
    name: String(s?.name || ''), each: !!s?.each, reqText: String(s?.reqText || ''),
    extracts: Array.isArray(s?.extracts) ? s.extracts.map(cleanRow) : [],
  })) : [];
  return out;
}

/** Config without anything secret (request texts may hold tokens / cookies, the webhook URL is a secret). */
export const stripSecrets = (c) => ({ ...c, steps: (c.steps || []).map((s) => ({ ...s, reqText: '' })) });

/** The main request: what was pasted, with the method / payload typed in the form on top (when given). */
export function mainRequest(reqText, override = {}) {
  const r = parseRequest(reqText);
  const method = (override.method || '').trim().toUpperCase();
  const out = { ...r, method: method || r.method };
  if (override.body !== undefined && override.body !== null) out.body = override.body === '' ? null : override.body;
  if (out.body && !method && !override.method && r.method === 'GET' && override.body) out.method = 'POST';
  if (out.body && !out.headers.some(([n]) => n.toLowerCase() === 'content-type')) {
    const t = out.body.trim();
    out.headers = [...out.headers, ['Content-Type', /^[{[]/.test(t) ? 'application/json' : 'application/x-www-form-urlencoded']];
  }
  return out;
}

/** Steps whose request box is empty (request texts are not saved between visits) are skipped. */
export const activeSteps = (c) => (c.target === 'page' ? [] : c.steps.filter((s) => (s.reqText || '').trim()));

/** buildSnippet options from the form. Throws with a readable message when a request does not parse. */
export function optsFromConfig(c, reqText, webhookUrl, override) {
  const page = c.target === 'page';
  const parse = (text, label) => { try { return parseRequest(text); } catch (e) { throw new Error(label + ': ' + e.message); } };
  let request;
  if (!page) { try { request = mainRequest(reqText, override); } catch (e) { throw new Error('Request chính: ' + e.message); } }
  return {
    target: c.target,
    request,
    steps: activeSteps(c).map((s) => ({ name: s.name, each: s.each, request: parse(s.reqText, `Bước ${c.steps.indexOf(s) + 1}`), extracts: s.extracts })),
    name: c.name, every: c.every, jitter: c.jitter, timeout: c.timeout, maxRuns: c.maxRuns, mode: c.mode, onMatch: c.onMatch,
    streak: c.streak, cooldown: c.cooldown, hours: { from: c.hoursFrom, to: c.hoursTo }, startAt: c.startAt, countdown: { far: c.countFar, near: c.countNear },
    watchDom: c.watchDom, background: c.background, panel: c.panel, persist: c.persist,
    guard: { auth: c.guardAuth, errors: c.guardErrors, missing: c.guardMissing },
    conditions: c.conds, records: c.records,
    actions: {
      desktop: c.desktop, sound: c.sound, title: c.title, webhook: { kind: c.webhookKind, url: webhookUrl }, message: c.message,
      click: c.click, save: c.save, keepLog: c.keepLog, logFormat: c.logFormat, autoSave: c.autoSave, onEach: c.onEach, onMatch: c.onMatchCode,
    },
    media: c.media,
    output: c.output, match: c.match, minify: c.minify,
  };
}

// ---------- share links: #poll=<base64url of JSON> ----------

const b64url = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0)));

/** Only what differs from the defaults, without secrets: short links. */
export function encodeShare(c) {
  const s = stripSecrets(c);
  const diff = Object.fromEntries(Object.entries(s).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(CONFIG_DEFAULTS[k])));
  return b64url(JSON.stringify({ v: 1, c: diff }));
}
export function decodeShare(str) {
  let data;
  try { data = JSON.parse(unb64url(str)); } catch { throw new Error('Link cấu hình hỏng'); }
  if (data?.v !== 1 || typeof data.c !== 'object') throw new Error('Link cấu hình không đúng định dạng');
  return normalizeConfig(data.c);
}

// ---------- presets ----------

export const PRESETS = [
  {
    id: 'job', name: 'Chờ job xong', desc: 'Gọi API trạng thái, báo khi status = DONE hoặc lỗi',
    config: { target: 'api', name: 'job', every: 10, onMatch: 'stop', mode: 'any',
      conds: [{ source: 'json', path: 'status', op: 'matches', value: '/^(done|success|completed)$/i' }, { source: 'json', path: 'status', op: 'matches', value: '/fail|error/i' }] },
  },
  {
    id: 'stock', name: 'Săn hàng còn', desc: 'Trang sản phẩm: báo và bấm Mua khi hết "Hết hàng"',
    config: { target: 'page', name: 'san-hang', every: 15, jitter: 20, onMatch: 'stop', watchDom: true, persist: true,
      conds: [{ source: 'text', op: 'notContains', value: 'Hết hàng' }, { source: 'el', path: 'button[type=submit]', pick: 'exists', op: 'truthy' }],
      click: 'button[type=submit]' },
  },
  {
    id: 'price', name: 'Theo dõi giá giảm', desc: 'Ghi giá mỗi lần, báo khi giảm ≥ 10% so với lúc bắt đầu',
    config: { target: 'page', name: 'gia', every: 300, jitter: 20, onMatch: 'continue', cooldown: 3600, persist: true, keepLog: true,
      conds: [{ source: 'el', path: '.price', pick: 'number', op: 'decPct', value: '10' }],
      records: [{ label: 'Giá', source: 'el', path: '.price', pick: 'number' }],
      message: 'Giá giảm còn {Giá} — {url}' },
  },
  {
    id: 'change', name: 'Báo khi trang đổi', desc: 'So nội dung một vùng mỗi lần, báo khi khác lần trước',
    config: { target: 'page', name: 'trang-doi', every: 60, onMatch: 'continue', cooldown: 300, persist: true,
      conds: [{ source: 'el', path: 'main', op: 'changed' }] },
  },
  {
    id: 'media', name: 'Gom ảnh mới', desc: 'Mỗi lần kiểm tra lưu ảnh mới xuất hiện (bỏ ảnh nhỏ, nén ZIP)',
    config: { target: 'page', name: 'anh', every: 30, onMatch: 'continue', persist: true, desktop: false, sound: false, title: false, conds: [],
      media: { ...MEDIA_DEFAULTS, on: true, when: 'each', types: ['img'], minW: 300, minH: 300, onlyNew: true, zip: true } },
  },
  {
    id: 'errors', name: 'API trả lỗi', desc: 'Báo khi API trả 5xx hoặc chậm, chạy liên tục',
    config: { target: 'api', name: 'health', every: 30, timeout: 10, onMatch: 'continue', cooldown: 600, keepLog: true, guardErrors: 3,
      conds: [{ source: 'status', op: 'gte', value: '500' }] },
  },
  {
    id: 'count', name: 'Đếm danh sách', desc: 'Báo khi danh sách có thêm mục (vd. đơn mới, tin mới)',
    config: { target: 'page', name: 'danh-sach', every: 60, onMatch: 'continue', persist: true, keepLog: true,
      conds: [{ source: 'el', path: '.item', pick: 'count', op: 'inc' }],
      records: [{ label: 'Số mục', source: 'el', path: '.item', pick: 'count' }] },
  },
];

/** A preset applied over the defaults (request and webhook stay as they are in the form). */
export const presetConfig = (id) => normalizeConfig({ ...CONFIG_DEFAULTS, ...(PRESETS.find((p) => p.id === id)?.config || {}) });
