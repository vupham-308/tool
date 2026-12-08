// "Gọi API lặp" tab: generates a script for the DevTools console (or a Tampermonkey userscript) that, on a timer,
// either calls an API / downloads a page (from the target page's origin, with its cookies: no CORS, no backend)
// or reads the page that is open, then checks conditions and acts: notify, click, save files, run custom code.
// The script only contains the code of the features that are switched on.

export { parseCurl, parseFetch, parseRequest, shellWords, splitHeaders } from './pollRequest.js';
import { splitHeaders } from './pollRequest.js';

// ---------- what a condition reads ----------

export const SOURCES = [
  { id: 'json', name: 'Trường JSON', api: true, hint: 'vd. data.items[0].status, items[-1].price' },
  { id: 'el', name: 'Element (CSS selector)', api: true, page: true, hint: 'vd. #price, .product .stock, button.buy' },
  { id: 'status', name: 'HTTP status', api: true },
  { id: 'header', name: 'Header phản hồi', api: true, hint: 'tên header, vd. x-ratelimit-remaining' },
  { id: 'text', name: 'Toàn bộ chữ', api: true, page: true },
  { id: 'js', name: 'Biểu thức JS', api: true, page: true, hint: 'json, text, doc, $(sel), $$(sel), status, headers, prev, n — vd. $$(".item").length' },
];
const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

export const PICKS = [
  { id: 'text', name: 'chữ' },
  { id: 'number', name: 'số trong chữ' },
  { id: 'count', name: 'số lượng' },
  { id: 'exists', name: 'có hay không' },
  { id: 'value', name: 'value (ô nhập)' },
  { id: 'attr', name: 'thuộc tính…' },
  { id: 'html', name: 'HTML bên trong' },
];
const PICK = Object.fromEntries(PICKS.map((p) => [p.id, p]));

export const OPS = [
  { id: 'eq', name: '=', value: true },
  { id: 'ne', name: '≠', value: true },
  { id: 'gt', name: '>', value: true },
  { id: 'gte', name: '≥', value: true },
  { id: 'lt', name: '<', value: true },
  { id: 'lte', name: '≤', value: true },
  { id: 'contains', name: 'chứa', value: true },
  { id: 'notContains', name: 'không chứa', value: true },
  { id: 'matches', name: 'khớp regex', value: true },
  { id: 'exists', name: 'có giá trị' },
  { id: 'missing', name: 'trống / không có' },
  { id: 'truthy', name: 'đúng (truthy)' },
  { id: 'falsy', name: 'sai (falsy)' },
  { id: 'changed', name: 'đổi so với lần trước' },
];
const OP = Object.fromEntries(OPS.map((o) => [o.id, o]));

/** "data.items[0]['a.b']" → ['data', 'items', 0, 'a.b']. A leading "$" or "$." is allowed. */
export function parsePath(path) {
  const s = (path || '').trim().replace(/^\$\.?/, '');
  const out = [];
  let i = 0;
  while (i < s.length) {
    if (s[i] === '.') { i++; if (s[i] === '.' || s[i] === '[' || i >= s.length) throw new Error('Đường dẫn sai gần "' + s.slice(i - 1, i + 6) + '"'); continue; }
    if (s[i] === '[') {
      const rest = s.slice(i);
      const n = rest.match(/^\[\s*(-?\d+)\s*\]/);
      const q = rest.match(/^\[\s*(["'])((?:\\.|(?!\1).)*)\1\s*\]/);
      if (n) { out.push(Number(n[1])); i += n[0].length; }
      else if (q) { out.push(q[2].replace(/\\(.)/g, '$1')); i += q[0].length; }
      else throw new Error('Đường dẫn sai gần "' + rest.slice(0, 8) + '"');
      continue;
    }
    const m = s.slice(i).match(/^[^.[]+/);
    out.push(m[0].trim()); i += m[0].length;
  }
  return out;
}

/** The value typed in the box: a JSON literal (42, true, null, "x", […]) when it parses, else the plain text. */
export function parseLiteral(text) {
  const t = (text ?? '').trim();
  if (/^(-?\d|true$|false$|null$|["[{])/.test(t)) { try { return JSON.parse(t); } catch { /* plain text */ } }
  return text ?? '';
}

/** "/ab+c/i" → { source: 'ab+c', flags: 'i' }; anything else is the pattern itself. */
export function parseRegex(text) {
  const m = (text || '').match(/^\/(.+)\/([dgimsuvy]*)$/s);
  const r = m ? { source: m[1], flags: m[2].replace(/[gy]/g, '') } : { source: text || '', flags: '' };
  new RegExp(r.source, r.flags); // throws on a bad pattern
  return r;
}

const js = (v) => JSON.stringify(v);
const shorten = (s, n = 40) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const opOf = (c) => (OP[c.op] ? c.op : c.source === 'js' ? 'truthy' : 'eq');

/** What the condition / recorded value reads, as a short label. */
export function readLabel(c) {
  const p = (c.path || '').trim();
  switch (c.source) {
    case 'js': return 'JS: ' + shorten((c.expr || '').trim());
    case 'status': return 'HTTP status';
    case 'text': return 'toàn bộ chữ';
    case 'header': return 'header ' + p;
    case 'el': {
      const pick = PICK[c.pick] ? c.pick : 'text';
      return shorten(p, 34) + ' [' + (pick === 'attr' ? '@' + (c.attr || '').trim() : PICK[pick].name) + ']';
    }
    default: return p || '(cả JSON)';
  }
}

/** Human label for one condition, also the key in the console log and in saved files. */
export function conditionLabel(c) {
  const op = OP[opOf(c)];
  if (c.source === 'js' && op.id === 'truthy') return readLabel(c);
  return readLabel(c) + ' ' + op.name + (op.value ? ' ' + shorten(String(c.value ?? '').trim(), 30) : '');
}

const JS_VARS = ['json', 'text', 'status', 'headers', 'doc', 'n'];

/** Source of `(r, p) => value` for a condition or a recorded value. r: this check, p: the previous one. */
function readSource(c, where, target) {
  const p = (c.path || '').trim();
  if (target === 'page' && !SRC[c.source]?.page) throw new Error(where + `"${SRC[c.source]?.name || c.source}" chỉ dùng khi gọi API`);
  switch (c.source) {
    case 'status': return '(r) => r.status';
    case 'text': return '(r) => r.text';
    case 'header':
      if (!p) throw new Error(where + 'chưa có tên header');
      return `(r) => r.headers[${js(p.toLowerCase())}]`;
    case 'el': {
      if (!p) throw new Error(where + 'chưa có CSS selector');
      if (typeof document !== 'undefined') { try { document.createDocumentFragment().querySelector(p); } catch { throw new Error(where + 'CSS selector sai: ' + p); } }
      const pick = PICK[c.pick] ? c.pick : 'text';
      if (pick === 'attr' && !(c.attr || '').trim()) throw new Error(where + 'chưa có tên thuộc tính');
      return `(r) => pick(r.doc, ${js(p)}, ${js(pick)}${pick === 'attr' ? ', ' + js(c.attr.trim()) : ''})`;
    }
    case 'js': {
      const expr = (c.expr || '').trim();
      if (!expr) throw new Error(where + 'chưa có biểu thức');
      try { new Function(...JS_VARS, '$', '$$', 'prev', `return (${expr});`); } catch (e) { throw new Error(where + e.message); }
      // Only what the expression uses, so a JSON response is not parsed as HTML for nothing
      const uses = (v) => new RegExp(`(^|[^\\w$.])${v.replace(/\$/g, '\\$')}(?![\\w$])`).test(expr);
      const needDoc = uses('doc') || uses('$') || uses('$$');
      const vars = JS_VARS.filter((v) => (v === 'doc' ? needDoc : uses(v)));
      const pre = [
        vars.length ? `const { ${vars.join(', ')} } = r;` : '',
        uses('$') ? 'const $ = (s) => doc?.querySelector(s);' : '',
        uses('$$') ? 'const $$ = (s) => [...(doc?.querySelectorAll(s) ?? [])];' : '',
        uses('prev') ? 'const prev = p?.json;' : '',
      ].filter(Boolean).join(' ');
      return pre ? `(r, p) => { ${pre} return (${expr}); }` : `() => (${expr})`;
    }
    default: {
      let path;
      try { path = parsePath(p); } catch (e) { throw new Error(where + e.message); }
      return path.length ? `(r) => get(r.json, ${js(path)})` : '(r) => r.json';
    }
  }
}

function testSource(c, where) {
  const op = opOf(c);
  const raw = String(c.value ?? '');
  if (OP[op].value && !raw.trim() && op !== 'eq' && op !== 'ne') throw new Error(where + 'chưa có giá trị để so');
  if (op === 'matches') {
    let r;
    try { r = parseRegex(raw); } catch (e) { throw new Error(where + 'regex sai: ' + e.message); }
    return `((re) => (v) => v != null && re.test(typeof v === 'object' ? JSON.stringify(v) : String(v)))(new RegExp(${js(r.source)}, ${js(r.flags)}))`;
  }
  const x = js(parseLiteral(raw));
  return {
    eq: `(v) => same(v, ${x})`,
    ne: `(v) => !same(v, ${x})`,
    gt: `(v) => num(v) > num(${x})`,
    gte: `(v) => num(v) >= num(${x})`,
    lt: `(v) => num(v) < num(${x})`,
    lte: `(v) => num(v) <= num(${x})`,
    contains: `(v) => has(v, ${x})`,
    notContains: `(v) => !has(v, ${x})`,
    exists: '(v) => v != null',
    missing: '(v) => v == null',
    truthy: '(v) => !!v',
    falsy: '(v) => !v',
    changed: '(v, last) => last !== NONE && !same(v, last)',
  }[op];
}

/** Source of the CONDITIONS array: [{ label, read(r, p), test(v, last) }]. Throws, naming the condition, when one is invalid. */
export function conditionsSource(conds, target = 'api') {
  const lines = conds.map((c, n) => {
    const where = `Điều kiện ${n + 1}: `;
    return `  { label: ${js(conditionLabel(c))}, read: ${readSource(c, where, target)}, test: ${testSource(c, where)} },`;
  });
  return lines.length ? `[\n${lines.join('\n')}\n]` : '[]';
}

/** Source of the RECORDS array: [{ label, read(r, p) }], values saved with every check. */
export function recordsSource(records, target = 'api') {
  const seen = new Map();
  const lines = records.map((c, n) => {
    let label = (c.label || '').trim() || readLabel(c);
    const k = seen.get(label) || 0;
    seen.set(label, k + 1);
    if (k) label += ' (' + (k + 1) + ')';
    return `  { label: ${js(label)}, read: ${readSource(c, `Giá trị ghi lại ${n + 1}: `, target)} },`;
  });
  return lines.length ? `[\n${lines.join('\n')}\n]` : '[]';
}

// Helpers, each pasted into the script only when the generated code uses it.
const HELPERS = {
  get: { deps: [], src: `const get = (o, path) => path.reduce((v, k) => (v == null ? undefined
    : typeof k === 'number' && k < 0 && Array.isArray(v) ? v[v.length + k] : v[k]), o);` },
  same: { deps: [], src: `const same = (a, b) => a === b
    || (a != null && b != null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b))
    || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));` },
  has: { deps: ['same'], src: `const has = (a, b) => (typeof a === 'string' ? a.includes(String(b))
    : Array.isArray(a) ? a.some((x) => same(x, b))
    : a != null && typeof a === 'object' ? Object.prototype.hasOwnProperty.call(a, b) : false);` },
  num: { deps: [], src: `const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN);` },
  toNum: { deps: [], src: `// "1.299.000 ₫" → 1299000 · "$1,299.50" → 1299.5 · "12,5" → 12.5
  const toNum = (s) => {
    let t = (String(s).match(/-?\\d[\\d.,\\s]*/) || [''])[0].replace(/\\s/g, '').replace(/[.,]$/, '');
    if (!t) return NaN;
    const dot = t.lastIndexOf('.'), comma = t.lastIndexOf(',');
    if (dot >= 0 && comma >= 0) t = dot > comma ? t.replace(/,/g, '') : t.replace(/\\./g, '').replace(',', '.');
    else if (dot >= 0 || comma >= 0) {
      const sep = dot >= 0 ? '.' : ',', parts = t.split(sep);
      t = parts.length > 2 || parts[1].length === 3 ? parts.join('') : parts.join('.');
    }
    return Number(t);
  };` },
  pick: { deps: ['toNum'], src: `const pick = (doc, sel, what, attr) => {
    if (!doc) return undefined;
    if (what === 'count') return doc.querySelectorAll(sel).length;
    const e = doc.querySelector(sel);
    if (what === 'exists') return !!e;
    if (!e) return undefined;
    if (what === 'html') return e.innerHTML;
    if (what === 'value') return 'value' in e ? e.value : e.getAttribute('value');
    if (what === 'attr') return e.getAttribute(attr);
    const t = (e.innerText ?? e.textContent).replace(/\\s+/g, ' ').trim();
    return what === 'number' ? toNum(t) : t;
  };` },
};

/** The helper definitions the given code calls (with what they need), in a stable order. */
function helpersFor(code) {
  const need = new Set();
  const add = (n) => { if (need.has(n)) return; need.add(n); HELPERS[n].deps.forEach(add); };
  for (const n of Object.keys(HELPERS)) if (new RegExp(`\\b${n}\\(`).test(code)) add(n);
  return Object.keys(HELPERS).filter((n) => need.has(n)).map((n) => HELPERS[n].src).join('\n  ');
}

/** Compiles conditions (and recorded values) exactly as the script does, to try them on a sample response. */
export function compileConditions(conds, records = [], target = 'api') {
  const list = conditionsSource(conds, target), recs = recordsSource(records, target);
  return new Function(`const NONE = Symbol('none');\n  ${helpersFor(list + recs)}\n  return { NONE, list: ${list}, records: ${recs} };`)();
}

/** What conditions see: { status, ok, headers, text, json, doc }. doc is the text parsed as HTML, made on first use. */
export function responseOf(text, status = 200, headers = {}) {
  let json, doc;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return {
    status, ok: status >= 200 && status < 300, headers, text, json,
    get doc() { return (doc ??= typeof DOMParser === 'undefined' ? undefined : new DOMParser().parseFromString(text, 'text/html')); },
  };
}

/** Runs compiled conditions over successive responses, keeping the previous values like the script does. */
export function evaluate(compiled, responses, mode = 'all') {
  const last = compiled.list.map(() => compiled.NONE);
  let prevR;
  return responses.map((r, n) => {
    r.n = n + 1;
    const results = compiled.list.map((c, i) => {
      let value, pass = false, error = '';
      try { value = c.read(r, prevR); pass = !!c.test(value, last[i]); } catch (e) { error = e.message; }
      last[i] = value;
      return { label: c.label, value, pass, error };
    });
    const values = Object.fromEntries(compiled.records.map((c) => { try { return [c.label, c.read(r, prevR)]; } catch (e) { return [c.label, '⚠ ' + e.message]; } }));
    prevR = r;
    const matched = results.length > 0 && (mode === 'any' ? results.some((x) => x.pass) : results.every((x) => x.pass));
    return { results, values, matched };
  });
}

// ---------- script ----------

export const WEBHOOKS = [
  { id: '', name: 'Không' },
  { id: 'ntfy', name: 'ntfy.sh (đẩy về điện thoại)', ph: 'https://ntfy.sh/ten-kenh-bi-mat' },
  { id: 'telegram', name: 'Telegram bot', ph: 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>' },
  { id: 'discord', name: 'Discord webhook', ph: 'https://discord.com/api/webhooks/…' },
  { id: 'slack', name: 'Slack webhook', ph: 'https://hooks.slack.com/services/…' },
  { id: 'json', name: 'URL tuỳ ý (POST JSON)', ph: 'https://…' },
];
const WEBHOOK_SEND = {
  ntfy: `fetch(WEBHOOK, { method: 'POST', body: msg, headers: { Title: 'poll ' + NAME, Tags: 'white_check_mark' } })`,
  telegram: `fetch(WEBHOOK + (WEBHOOK.includes('?') ? '&' : '?') + 'text=' + encodeURIComponent(msg))`,
  discord: `fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: msg }) })`,
  slack: `fetch(WEBHOOK, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ text: msg }) })`,
  json: `fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME, message: msg, results: state.results, values: state.values, status: state.last?.status }) })`,
};

export const SAVES = [
  { id: '', name: 'Không lưu' },
  { id: 'response', name: 'Nội dung nhận được (API) / HTML trang' },
  { id: 'values', name: 'Giá trị điều kiện + ghi lại (JSON)' },
];

export const MIN_INTERVAL = 2;
export const MAX_HISTORY = 10000;
const PLACEHOLDERS = /\{\{(n|ts|now|date|rand)\}\}/;

/** ASCII name (it also goes into an ntfy header and file names): accents removed, anything else becomes "-". */
export const safeName = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'api';

/** Body as code: pretty JSON when it is JSON, so it is easy to edit; otherwise the exact string. */
function bodySource(body) {
  try {
    const v = JSON.parse(body);
    if (v !== null && typeof v === 'object') return 'JSON.stringify(' + JSON.stringify(v, null, 2) + ')';
  } catch { /* not JSON */ }
  return js(body);
}

const indent = (s, pad) => s.replace(/\n/g, '\n' + pad);
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const HOOK_VARS = ['r', 'json', 'text', 'doc', '$', '$$', 'results', 'values', 'state', 'stop', 'notify', 'download', 'saveLog', 'click', 'sleep', 'log'];

/** "https://shop.vn/a/b" → "https://shop.vn/*" (for @match). */
export const matchPattern = (url) => { try { return new URL(url).origin + '/*'; } catch { return ''; } };

/**
 * Builds the script. opts:
 *   target: 'api' | 'page'            call an API / download a page, or read the page that is open
 *   request: { method, url, headers, body }   (api)
 *   name, every (s), jitter (%), timeout (s, api), maxRuns, mode: 'all'|'any', onMatch: 'stop'|'continue'
 *   watchDom (page: also check when the page changes), background (timer in a Web Worker)
 *   conditions: [{ source, path, pick, attr, expr, op, value }], records: [{ label, source, path, pick, attr, expr }]
 *   actions: { desktop, sound, title, webhook: { kind, url }, click, save, keepLog, logFormat: 'csv'|'json', autoSave, onEach, onMatch }
 *   output: 'console' | 'userscript', match (userscript @match), minify
 * Returns { code, warnings, origin }; throws on invalid input.
 */
export function buildSnippet(opts) {
  const target = opts.target === 'page' ? 'page' : 'api';
  const api = target === 'api';
  const a = opts.actions || {};
  const conditions = opts.conditions || [];
  const records = opts.records || [];
  const warnings = [];
  const name = safeName(opts.name);
  const minify = !!opts.minify;
  const cm = (s) => (minify ? '' : ' // ' + s);

  let every = Number(opts.every) || 10;
  if (every < MIN_INTERVAL) { warnings.push(`Khoảng cách tối thiểu là ${MIN_INTERVAL} giây, đã dùng ${MIN_INTERVAL} giây.`); every = MIN_INTERVAL; }
  const jitter = Math.min(50, Math.max(0, Number(opts.jitter) || 0)) / 100;
  const timeout = api ? Math.max(0, Number(opts.timeout) || 0) : 0;
  const maxRuns = Math.max(0, Math.floor(Number(opts.maxRuns) || 0));
  const background = opts.background !== false;
  const watchDom = !api && !!opts.watchDom;

  // ---- request ----
  let origin = '', reqSrc = '', fill = false;
  if (api) {
    const request = opts.request;
    if (!request?.url) throw new Error('Chưa có request');
    const { kept, dropped } = splitHeaders(request.headers || []);
    if (dropped.some((h) => /^cookie$/i.test(h))) warnings.push('Đã bỏ header Cookie: trình duyệt tự gửi cookie của trang khi bạn dán script vào đúng trang đó.');
    const other = dropped.filter((h) => !/^cookie$/i.test(h));
    if (other.length) warnings.push('Trình duyệt tự đặt các header này nên đã bỏ: ' + other.join(', ') + '.');
    if (kept.some(([n]) => /^authorization$/i.test(n))) warnings.push('Script có header Authorization: đừng chia sẻ đoạn code này.');
    if (['GET', 'HEAD'].includes(request.method) && request.body) warnings.push(`Request ${request.method} không được có body, đã bỏ body.`);
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) warnings.push(`Request ${request.method} có thể thay đổi dữ liệu trên máy chủ: kiểm tra kỹ trước khi cho chạy lặp.`);
    try { origin = new URL(request.url).origin; } catch { /* relative URL: runs on whatever page it is pasted in */ }
    const hasBody = request.body != null && request.body !== '' && !['GET', 'HEAD'].includes(request.method);
    fill = PLACEHOLDERS.test(request.url) || (hasBody && PLACEHOLDERS.test(request.body));
    reqSrc = `  const REQUEST = {
    url: ${js(request.url)},
    method: ${js(request.method)},
    headers: ${indent(kept.length ? JSON.stringify(Object.fromEntries(kept), null, 2) : '{}', '    ')},
    body: ${hasBody ? indent(bodySource(request.body), '    ') : 'undefined'},
  };${fill && !minify ? ' // {{n}} lần thứ mấy · {{ts}} mili-giây · {{now}} giờ ISO · {{date}} ngày · {{rand}} số ngẫu nhiên' : ''}\n`;
  }

  // ---- conditions, recorded values ----
  const condSrc = conditionsSource(conditions, target);
  const recSrc = recordsSource(records, target);
  if (!conditions.length) warnings.push('Chưa có điều kiện: script chỉ kiểm tra và ghi kết quả' + (a.keepLog ? ' vào nhật ký.' : ' ra console.'));
  const usesDoc = /\bpick\(|r\.doc\b|\bdoc\b/.test(condSrc + recSrc);

  // ---- actions ----
  const hook = (code, label) => {
    const c = (code || '').trim();
    if (!c) return '';
    try { new AsyncFunction(...HOOK_VARS, c); } catch (e) { throw new Error(`Code "${label}": ${e.message}`); }
    return c;
  };
  const onEach = hook(a.onEach, 'mỗi lần kiểm tra');
  const onMatchCode = hook(a.onMatch, 'khi đạt');
  const hooksUse = (v) => new RegExp(`\\b${v}\\b`).test(onEach + '\n' + onMatchCode);
  const wh = a.webhook?.kind && WEBHOOK_SEND[a.webhook.kind] && (a.webhook.url || '').trim() ? { kind: a.webhook.kind, url: a.webhook.url.trim() } : null;
  const clickSel = (a.click || '').trim();
  const save = SAVES.some((s) => s.id === a.save) ? a.save : '';
  const keepLog = !!a.keepLog || hooksUse('saveLog');
  const logFormat = a.logFormat === 'json' ? 'json' : 'csv';
  const needDownload = !!save || keepLog || hooksUse('download');
  const needClick = !!clickSel || hooksUse('click');
  const sound = !!a.sound, desktop = !!a.desktop, title = !!a.title;
  const needNotify = sound || desktop || title || !!wh || hooksUse('notify');
  if (!needNotify && !clickSel && !save && !onMatchCode && conditions.length) warnings.push('Chưa chọn cách báo hay hành động nào khi đạt: chỉ ghi ra console.');
  if (needDownload && !minify) warnings.push('Lần đầu lưu file, trình duyệt có thể hỏi cho phép tải nhiều file từ trang này.');

  const output = opts.output === 'userscript' ? 'userscript' : 'console';
  const match = (opts.match || '').trim() || (api ? matchPattern(opts.request?.url) : '');
  if (output === 'userscript' && !match) throw new Error('Userscript cần trang áp dụng (@match), vd. https://shop.vn/*');
  if (output === 'userscript' && opts.onMatch !== 'continue' && conditions.length) {
    warnings.push('Userscript chạy lại mỗi lần tải trang: đạt rồi dừng chỉ có tác dụng tới lần tải trang sau.');
  }

  // ---- assemble ----
  const S = [];
  const add = (s) => { if (s) S.push(s); };
  const where = api ? (origin ? `của trang ${origin}` : 'của trang có API này') : 'của trang cần theo dõi';
  if (output === 'console' && !minify) {
    add(`// ── Hộp đồ nghề · ${api ? 'Gọi API lặp' : 'Theo dõi trang'}: ${name} ──
// Dán vào Console (F12) ${where} rồi Enter.
// Dừng: poll[${js(name)}].stop()   ·   Lần cuối: poll[${js(name)}].last${keepLog ? `   ·   Lưu nhật ký: poll[${js(name)}].saveLog()` : ''}`);
  }
  add(`(() => {
  const NAME = ${js(name)};`);
  add(reqSrc.replace(/\n$/, ''));
  add(`  const EVERY = ${every * 1000};${cm('ms giữa hai lần ' + (api ? 'gọi (lỗi 429 / 5xx / mạng: tự giãn, tối đa 5 phút)' : 'kiểm tra'))}`);
  if (jitter) add(`  const JITTER = ${jitter};${cm('lệch ngẫu nhiên ±' + Math.round(jitter * 100) + '% để nhịp gọi không đều')}`);
  if (timeout) add(`  const TIMEOUT = ${timeout * 1000};${cm('ms, quá thì huỷ request')}`);
  add(`  const MAX_RUNS = ${maxRuns};${cm('0 = không giới hạn')}`);
  if (conditions.length > 1) add(`  const MODE = ${js(opts.mode === 'any' ? 'any' : 'all')};${cm("'all': mọi điều kiện cùng đạt · 'any': chỉ cần một")}`);
  add(`  const ON_MATCH = ${js(opts.onMatch === 'continue' ? 'continue' : 'stop')};${cm("'stop': dừng khi đạt · 'continue': chạy tiếp, báo lại khi đạt lần sau")}`);
  if (wh) add(`  const WEBHOOK = ${js(wh.url)};`);
  if (clickSel) add(`  const CLICK = ${js(clickSel)};${cm('bấm element này khi đạt')}`);
  if (keepLog) add(`  const LOG_FORMAT = ${js(logFormat)};${cm(`'csv' | 'json' · giữ tối đa ${MAX_HISTORY} dòng`)}`);
  add('');
  add(`  const NONE = Symbol('none');`);
  add('  ' + helpersFor(condSrc + recSrc));
  add(`  const CONDITIONS = ${indent(condSrc, '  ')};`);
  if (records.length) add(`  const RECORDS = ${indent(recSrc, '  ')};`);
  add(`
  const log = (...a) => console.log('%c[poll ' + NAME + ']', 'color:#10b981;font-weight:bold', ...a);
  const show = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > 80 ? s.slice(0, 79) + '…' : s; };
  const reg = (window.poll ||= {});
  reg[NAME]?.stop?.('chạy lại');
  const state = { runs: 0, last: null, results: [], values: {}${keepLog ? ', history: []' : ''} };
  let stopped = false;`);

  if (fill) {
    add(`  const fill = (s, n) => s && s.replace(/\\{\\{(n|ts|now|date|rand)\\}\\}/g, (_, k) => ({
    n, ts: Date.now(), now: new Date().toISOString(), date: new Date().toISOString().slice(0, 10), rand: Math.random().toString(36).slice(2, 10),
  })[k]);`);
  }

  if (background) {
    add(`
  // Hẹn giờ trong Web Worker: tab ẩn vẫn chạy đúng nhịp hơn (trang chặn Worker thì dùng setTimeout)
  let worker = null;
  try { worker = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)']))); } catch { /* CSP */ }
  let timer = 0, wake = null;
  const wait = (ms) => new Promise((ok) => {
    const done = () => { clearTimeout(timer); wake = null; ok(); };
    wake = done;
    timer = setTimeout(done, worker ? ms + 1500 : ms);
    if (worker) { worker.onmessage = done; worker.postMessage(ms); }
  });`);
  } else {
    add(`
  let timer = 0, wake = null;
  const wait = (ms) => new Promise((ok) => { wake = () => { clearTimeout(timer); wake = null; ok(); }; timer = setTimeout(wake, ms); });`);
  }
  if (hooksUse('sleep')) add(`  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));`);

  if (sound) {
    add(`
  let audio = null;
  try {
    audio = new AudioContext();
    if (audio.state === 'suspended') {
      log('Bấm vào trang một lần để cho phép phát tiếng báo.');
      addEventListener('pointerdown', () => audio.resume(), { once: true, capture: true });
    }
  } catch { audio = null; }
  const beep = () => {
    if (!audio) return;
    [0, 0.3, 0.6].forEach((t) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + t;
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.25, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      o.connect(g).connect(audio.destination);
      o.start(at); o.stop(at + 0.25);
    });
  };`);
  }
  if (desktop) {
    add(`  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().then((p) => p !== 'granted' && log('Không có quyền thông báo màn hình.'));
  }`);
  }
  if (title) {
    add(`  let flash = 0;
  const flashTitle = (text) => {
    clearInterval(flash);
    const old = document.title;
    let on = false;
    flash = setInterval(() => { on = !on; document.title = on ? '🔔 ' + text : old; }, 800);
    const off = () => { clearInterval(flash); document.title = old; removeEventListener('focus', off); };
    addEventListener('focus', off);
    if (document.hasFocus()) setTimeout(off, 10000);
  };`);
  }
  if (needNotify) {
    add(`
  const notify = (msg) => {
    log(msg);${sound ? '\n    beep();' : ''}${title ? "\n    flashTitle(NAME + ' đạt');" : ''}${desktop ? `
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification('poll ' + NAME, { body: msg, requireInteraction: true });
      n.onclick = () => { window.focus(); n.close(); };
    }` : ''}${wh ? `\n    ${WEBHOOK_SEND[wh.kind]}.catch((e) => log('Gửi webhook lỗi:', e.message));` : ''}
  };`);
  }
  if (needDownload) {
    add(`
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const download = (data, file, type = 'text/plain') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type + ';charset=utf-8' }));
    a.download = file;
    a.style.display = 'none';
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    log('Đã lưu file ' + file);
  };`);
  }
  if (keepLog) {
    add(`  const saveLog = (fmt = LOG_FORMAT) => {
    const rows = state.history;
    if (!rows.length) return log('Nhật ký trống.');
    if (fmt === 'json') return download(JSON.stringify(rows, null, 2), NAME + '-log-' + stamp() + '.json', 'application/json');
    const cell = (v) => { const s = v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\\r\\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const cols = [...new Set(rows.flatMap(Object.keys))];
    download('\\ufeff' + [cols.map(cell).join(','), ...rows.map((row) => cols.map((k) => cell(row[k])).join(','))].join('\\r\\n'), NAME + '-log-' + stamp() + '.csv', 'text/csv');
  };
  state.saveLog = saveLog;`);
  }
  if (needClick) {
    add(`  const click = (sel) => {
    const e = document.querySelector(sel);
    if (!e) return log('Không thấy element để bấm:', sel), false;
    e.scrollIntoView({ block: 'center' });
    e.click();
    log('Đã bấm', sel);
    return true;
  };`);
  }
  if (onEach || onMatchCode) {
    const ctx = `{ ${HOOK_VARS.filter((v) => new RegExp(`(^|[^\\w$.])${v.replace(/\$/g, '\\$')}(?![\\w$])`).test(onEach + '\n' + onMatchCode)).join(', ')} }`;
    const fn = (id, code, label) => code && `  // ${label}: viết JS tuỳ ý (có await). Dùng được: ${HOOK_VARS.join(', ')}
  const ${id} = async (${ctx}) => {
    ${indent(code, '    ')}
  };`;
    add(fn('onEachHook', onEach, 'Mỗi lần kiểm tra'));
    add(fn('onMatchHook', onMatchCode, 'Khi đạt điều kiện'));
    add(`  const runHook = async (fn, label, r) => {
    try {
      await fn({ r, json: r.json, get text() { return r.text; }, get doc() { return r.doc; },
        $: (s) => r.doc?.querySelector(s), $$: (s) => [...(r.doc?.querySelectorAll(s) ?? [])],
        results: state.results, values: state.values, state, stop, log${needNotify ? ', notify' : ''}${needDownload ? ', download' : ''}${keepLog ? ', saveLog' : ''}${needClick ? ', click' : ''}${hooksUse('sleep') ? ', sleep' : ''} });
    } catch (e) { log('Lỗi trong code "' + label + '":', e); }
  };`);
  }

  // what one check sees
  if (api) {
    add(`
  const fetchOnce = async () => {
    const n = state.runs + 1;
    try {
      const res = await fetch(${fill ? 'fill(REQUEST.url, n)' : 'REQUEST.url'}, {
        method: REQUEST.method, headers: REQUEST.headers, body: ${fill ? 'fill(REQUEST.body, n)' : 'REQUEST.body'},
        credentials: 'include', cache: 'no-store'${timeout ? ', signal: AbortSignal.timeout(TIMEOUT)' : ''},
      });
      const text = await res.text();
      let json${usesDoc ? ', doc' : ''};
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      return {
        r: { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers), text, json${usesDoc ? `,
          get doc() { return (doc ??= new DOMParser().parseFromString(text, 'text/html')); }` : ''} },
        error: res.status === 429 || res.status >= 500,
        retryAfter: Number(res.headers.get('retry-after')) * 1000 || 0,
      };
    } catch (e) {
      return { failed: e.name === 'TimeoutError' ? 'Quá thời gian chờ' : 'Lỗi mạng / CORS: ' + e.message };
    }
  };`);
  } else {
    add(`
  const snapshot = () => ({ doc: document, url: location.href, get text() { return document.body.innerText; } });`);
  }

  // one check
  const histRow = keepLog ? `
    state.history.push({ '#': r.n, time: new Date().toISOString(),${api ? ' status: r.status,' : ''} matched,
      ...Object.fromEntries(state.results.map((x) => [x.label, x.error ? '⚠ ' + x.error : x.value])), ...state.values });
    if (state.history.length > ${MAX_HISTORY}) state.history.shift();` : '';
  const ext = api ? `r.json !== undefined ? '.json' : /^\\s*</.test(r.text) ? '.html' : '.txt'` : '';
  const saveAct = save === 'response'
    ? (api ? `\n      download(r.text, NAME + '-' + stamp() + (${ext}), r.headers['content-type'] || 'text/plain');`
      : `\n      download('<!DOCTYPE html>\\n' + document.documentElement.outerHTML, NAME + '-' + stamp() + '.html', 'text/html');`)
    : save === 'values' ? `\n      download(JSON.stringify({ time: new Date().toISOString(), results: state.results, values: state.values }, null, 2), NAME + '-' + stamp() + '.json', 'application/json');` : '';
  const anyAction = needNotify || clickSel || saveAct || onMatchCode;
  add(`
  let last = CONDITIONS.map(() => NONE), prevR, wasMatch = false, busy = false;
  const check = async (r) => {
    if (busy || stopped) return;
    busy = true;
    r.n = ++state.runs;
    state.last = r;
    state.results = CONDITIONS.map((c, i) => {
      let value, pass = false, error = '';
      try { value = c.read(r, prevR); pass = !!c.test(value, last[i]); } catch (e) { error = e.message; }
      last[i] = value;
      return { label: c.label, value, pass, error };
    });${records.length ? `
    state.values = Object.fromEntries(RECORDS.map((c) => { try { return [c.label, c.read(r, prevR)]; } catch (e) { return [c.label, '⚠ ' + e.message]; } }));` : ''}
    prevR = r;
    const matched = state.results.length > 0 && ${conditions.length > 1 ? "(MODE === 'any' ? state.results.some((x) => x.pass) : state.results.every((x) => x.pass))" : 'state.results.every((x) => x.pass)'};
    log('#' + r.n${api ? ", 'HTTP ' + r.status" : ''}, matched ? '✅ ĐẠT' : state.results.length ? '· chưa đạt' : '',
      { ...Object.fromEntries(state.results.map((x) => [(x.pass ? '✓ ' : '✗ ') + x.label, x.error ? '⚠ ' + x.error : x.value])), ...state.values });${histRow}${onEach ? `
    await runHook(onEachHook, 'mỗi lần kiểm tra', r);` : ''}
    if (matched && !wasMatch) {${anyAction ? '' : `\n      log('✅ Đạt điều kiện.');`}${needNotify ? `
      notify('✅ ' + NAME + ': đạt điều kiện\\n' + [...state.results.map((x) => (x.pass ? '✓ ' : '✗ ') + x.label + ' → ' + show(x.value)),
        ...Object.entries(state.values).map(([k, v]) => '• ' + k + ': ' + show(v))].join('\\n'));` : !anyAction ? '' : `\n      log('✅ Đạt điều kiện.');`}${clickSel ? '\n      click(CLICK);' : ''}${saveAct}${onMatchCode ? `
      await runHook(onMatchHook, 'khi đạt', r);` : ''}
    }
    wasMatch = matched;
    busy = false;
    if (matched && ON_MATCH === 'stop') stop('đạt điều kiện');
    else if (MAX_RUNS && state.runs >= MAX_RUNS) stop('đủ ' + MAX_RUNS + ' lần');
  };`);

  add(`
  ${watchDom ? 'let mo = null;\n  ' : ''}const stop = (why = 'dừng tay') => {
    if (stopped) return;
    stopped = true;
    wake?.();${background ? '\n    worker?.terminate();' : ''}${watchDom ? '\n    mo?.disconnect();' : ''}
    log('Đã dừng (' + why + ') sau ' + state.runs + ' lần kiểm tra.');${keepLog && a.autoSave ? '\n    if (state.history.length) saveLog();' : ''}
  };
  state.stop = stop;
  reg[NAME] = state;`);

  const nextDelay = jitter ? 'Math.round(delay * (1 + (Math.random() * 2 - 1) * JITTER))' : 'delay';
  if (api) {
    add(`
  (async () => {
    log('Bắt đầu: ' + REQUEST.method + ' ' + REQUEST.url + ' mỗi ' + EVERY / 1000 + ' giây' + (MAX_RUNS ? ', tối đa ' + MAX_RUNS + ' lần' : '') + '.');
    let delay = EVERY;
    while (!stopped) {
      const out = await fetchOnce();
      if (stopped) break;
      if (out.failed) {
        state.runs++;
        log('#' + state.runs, out.failed);
        if (MAX_RUNS && state.runs >= MAX_RUNS) { stop('đủ ' + MAX_RUNS + ' lần'); break; }
      } else await check(out.r);
      if (stopped) break;
      delay = out.failed || out.error ? Math.max(out.retryAfter || 0, Math.min(delay * 2, Math.max(EVERY, 300000))) : EVERY;
      if (out.failed || out.error) log('Chờ ' + Math.round(delay / 1000) + ' giây rồi thử lại.');
      await wait(${nextDelay});
    }
  })();`);
  } else {
    add(`
  (async () => {
    log('Bắt đầu theo dõi ' + location.href + ' mỗi ' + EVERY / 1000 + ' giây'${watchDom ? " + ' và mỗi khi trang thay đổi'" : ''} + '.');${watchDom ? `
    let t = 0;
    mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => check(snapshot()), 300); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });` : ''}
    const delay = EVERY;
    while (!stopped) {
      await check(snapshot());
      if (stopped) break;
      await wait(${nextDelay});
    }
  })();`);
  }
  add('})();');

  let code = S.join('\n');
  if (minify) code = code.split('\n').filter((l) => l.trim() && !/^\s*\/\/(?!\s*==)/.test(l)).join('\n');
  if (output === 'userscript') {
    code = `// ==UserScript==
// @name         Hộp đồ nghề · poll ${name}
// @namespace    hop-do-nghe
// @version      1.0
// @description  ${api ? 'Gọi API lặp' : 'Theo dõi trang'}, báo khi đạt điều kiện
// @match        ${match}
// @grant        none
// @run-at       document-idle
// ==/UserScript==
${minify ? '' : `// Cài bằng Tampermonkey / Violentmonkey: Create a new script → dán đè toàn bộ → Save.\n// Dừng trong Console: poll[${js(name)}].stop()\n`}${code}`;
  }
  return { code: code + '\n', warnings, origin: api ? origin : '' };
}
