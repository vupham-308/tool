// "Gọi API lặp" tab: reads a request copied from DevTools (cURL bash / cmd, "Copy as fetch", or a bare URL)
// and generates a snippet for the DevTools console of the target page. The snippet calls the API on a timer
// (from that page's origin, with its cookies: no CORS, no backend) and notifies when conditions on the response hold.

// ---------- request parsing ----------

/** Splits a POSIX shell command line into words: '…', "…", $'…', \-escapes, \-newline continuations. */
export function shellWords(src) {
  const out = [];
  let cur = null;
  let i = 0;
  const push = () => { if (cur !== null) out.push(cur); cur = null; };
  const ESC = { n: '\n', t: '\t', r: '\r', '0': '\0', a: '\x07', b: '\b', e: '\x1b', f: '\f', v: '\v' };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && (src[i + 1] === '\n' || (src[i + 1] === '\r' && src[i + 2] === '\n'))) { i += src[i + 1] === '\r' ? 3 : 2; continue; }
    if (/\s/.test(c)) { push(); i++; continue; }
    cur ??= '';
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new Error('Thiếu dấu \' đóng');
      cur += src.slice(i + 1, end); i = end + 1;
    } else if (c === '$' && src[i + 1] === "'") {
      i += 2;
      while (i < src.length && src[i] !== "'") {
        if (src[i] === '\\') {
          const n = src[i + 1];
          if (n === 'x' && /^[\da-f]{1,2}/i.test(src.slice(i + 2))) { const h = src.slice(i + 2).match(/^[\da-f]{1,2}/i)[0]; cur += String.fromCharCode(parseInt(h, 16)); i += 2 + h.length; continue; }
          if ((n === 'u' || n === 'U') && /^[\da-f]{4}/i.test(src.slice(i + 2))) { const h = src.slice(i + 2).match(n === 'u' ? /^[\da-f]{4}/i : /^[\da-f]{4,8}/i)[0]; cur += String.fromCodePoint(parseInt(h, 16)); i += 2 + h.length; continue; }
          cur += ESC[n] ?? n; i += 2;
        } else cur += src[i++];
      }
      if (i >= src.length) throw new Error('Thiếu dấu \' đóng');
      i++;
    } else if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"') {
        if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1])) { if (src[i + 1] !== '\n') cur += src[i + 1]; i += 2; } else cur += src[i++];
      }
      if (i >= src.length) throw new Error('Thiếu dấu " đóng');
      i++;
    } else if (c === '\\') {
      cur += src[i + 1] ?? ''; i += 2;
    } else cur += src[i++];
  }
  push();
  return out;
}

/** Chrome's "Copy as cURL (cmd)" escapes with ^; turn it back into bash-style quoting. */
const fromCmd = (s) => s.replace(/\^\r?\n\r?\n/g, '\n').replace(/\^\r?\n/g, ' ').replace(/\^(.)/g, '$1');

const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const IGNORED_WITH_ARG = new Set(['-o', '--output', '-m', '--max-time', '--connect-timeout', '-w', '--write-out', '--retry', '-x', '--proxy', '--cacert', '--cert', '--key', '-E', '-c', '--cookie-jar', '-r', '--range', '--resolve', '--limit-rate']);
const WITH_ARG = { X: '-X', H: '-H', d: '-d', A: '-A', b: '-b', u: '-u', e: '-e' };

/** Parses `curl …` into { method, url, headers: [[name, value]], body }. */
export function parseCurl(text) {
  const src = /\^"/.test(text) ? fromCmd(text) : text;
  const w = shellWords(src.trim());
  if (!w.length || !/^curl(\.exe)?$/i.test(w[0])) throw new Error('Lệnh phải bắt đầu bằng curl');
  let method = '', url = '', body = null, get = false, json = false;
  const headers = [];
  const data = [];
  const setHeader = (name, value) => {
    const i = headers.findIndex(([n]) => n.toLowerCase() === name.toLowerCase());
    if (i >= 0) headers[i] = [name, value]; else headers.push([name, value]);
  };
  for (let i = 1; i < w.length; i++) {
    let a = w[i], v;
    const eq = a.startsWith('--') ? a.indexOf('=') : -1;
    if (eq > 0) { v = a.slice(eq + 1); a = a.slice(0, eq); }
    else if (/^-[A-Za-z]./.test(a) && WITH_ARG[a[1]]) { v = a.slice(2); a = WITH_ARG[a[1]]; }
    const arg = () => (v !== undefined ? v : w[++i] ?? '');
    switch (a) {
      case '-X': case '--request': method = arg().toUpperCase(); break;
      case '-H': case '--header': {
        const h = arg();
        const c = h.indexOf(':');
        if (c > 0) { const value = h.slice(c + 1).trim(); if (value) setHeader(h.slice(0, c).trim(), value); }
        break;
      }
      case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii': data.push(arg()); break;
      case '--data-urlencode': {
        const d = arg();
        const e = d.indexOf('=');
        data.push(e > 0 ? d.slice(0, e) + '=' + encodeURIComponent(d.slice(e + 1)) : encodeURIComponent(d.replace(/^=/, '')));
        break;
      }
      case '--json': data.push(arg()); json = true; break;
      case '-b': case '--cookie': setHeader('Cookie', arg()); break;
      case '-u': case '--user': setHeader('Authorization', 'Basic ' + b64(arg())); break;
      case '-A': case '--user-agent': setHeader('User-Agent', arg()); break;
      case '-e': case '--referer': setHeader('Referer', arg()); break;
      case '-G': case '--get': get = true; break;
      case '-I': case '--head': method = 'HEAD'; break;
      case '--url': url = arg(); break;
      default:
        if (IGNORED_WITH_ARG.has(a)) { arg(); break; }
        if (a.startsWith('-')) break; // --compressed, -s, -L, -k, -sSL…: no effect on the request itself
        if (!url) url = a;
    }
  }
  if (!url) throw new Error('Không thấy URL trong lệnh curl');
  if (data.length) {
    const joined = data.join('&');
    if (get) url += (url.includes('?') ? '&' : '?') + joined;
    else {
      body = joined;
      if (!headers.some(([n]) => n.toLowerCase() === 'content-type')) {
        setHeader('Content-Type', json ? 'application/json' : 'application/x-www-form-urlencoded');
      }
      if (json && !headers.some(([n]) => n.toLowerCase() === 'accept')) setHeader('Accept', 'application/json');
    }
  }
  return { method: method || (body !== null ? 'POST' : 'GET'), url, headers, body };
}

/** Parses Chrome / Firefox "Copy as fetch": fetch("url", { …JSON… }); */
export function parseFetch(text) {
  const m = text.trim().match(/^(?:await\s+)?fetch\s*\(\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`)\s*(?:,\s*([\s\S]*?))?\s*\)\s*;?$/);
  if (!m) throw new Error('Không đọc được lệnh fetch(…)');
  const q = m[1];
  const url = q[0] === '"' ? JSON.parse(q) : q.slice(1, -1).replace(/\\(.)/g, '$1');
  let init = {};
  if (m[2]) {
    try { init = JSON.parse(m[2]); } catch { throw new Error('Tham số thứ hai của fetch phải là JSON (như khi chép bằng "Copy as fetch")'); }
  }
  const headers = Object.entries(init.headers || {}).map(([n, v]) => [n, String(v)]);
  const body = init.body == null ? null : String(init.body);
  return { method: (init.method || (body !== null ? 'POST' : 'GET')).toUpperCase(), url, headers, body };
}

/** Any of: curl …, fetch(…), or a bare http(s) URL. */
export function parseRequest(text) {
  const t = (text || '').trim();
  if (!t) throw new Error('Chưa có request');
  if (/^curl(\.exe)?\s/i.test(t)) return parseCurl(t);
  if (/^(await\s+)?fetch\s*\(/.test(t)) return parseFetch(t);
  if (/^(https?:\/\/|\/)\S*$/i.test(t)) return { method: 'GET', url: t, headers: [], body: null };
  throw new Error('Dán lệnh curl, lệnh fetch(…) hoặc một URL');
}

// The browser sets these itself (fetch refuses or ignores them); cookies go along anyway with credentials: 'include'.
const FORBIDDEN = /^(:.*|accept-charset|accept-encoding|access-control-request-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|te|trailer|transfer-encoding|upgrade|via|user-agent|priority|proxy-.*|sec-.*)$/i;

/** Headers fetch may send, and the names it may not. */
export function splitHeaders(headers) {
  const kept = [], dropped = [];
  for (const [n, v] of headers) (FORBIDDEN.test(n) ? dropped : kept).push([n, v]);
  return { kept, dropped: dropped.map(([n]) => n) };
}

// ---------- conditions ----------

export const SOURCES = [
  { id: 'json', name: 'Trường JSON', hint: 'vd. data.items[0].status, items[-1].price' },
  { id: 'status', name: 'HTTP status' },
  { id: 'header', name: 'Header phản hồi', hint: 'tên header, vd. x-ratelimit-remaining' },
  { id: 'text', name: 'Toàn bộ nội dung' },
  { id: 'js', name: 'Biểu thức JS', hint: 'dùng json, status, text, headers, prev; vd. json.items.some(i => i.stock > 0)' },
];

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

/** Human label for one condition, also used as the key in the console log. */
export function conditionLabel(c) {
  if (c.source === 'js') return 'JS: ' + shorten((c.expr || '').trim());
  const field = c.source === 'json' ? (c.path || '').trim() || '(cả JSON)' : c.source === 'header' ? 'header ' + (c.path || '').trim() : c.source === 'status' ? 'HTTP status' : 'nội dung';
  const op = OP[c.op] || OP.eq;
  return field + ' ' + op.name + (op.value ? ' ' + shorten(String(c.value ?? '').trim(), 30) : '');
}

/**
 * Source for `const CONDITIONS = [ … ]` in the snippet. Each entry: { label, read(r), test(v, prev, r) }.
 * Throws with the condition number when one is invalid.
 */
export function conditionsSource(conds) {
  const lines = conds.map((c, n) => {
    const where = `Điều kiện ${n + 1}: `;
    const label = js(conditionLabel(c));
    if (c.source === 'js') {
      const expr = (c.expr || '').trim();
      if (!expr) throw new Error(where + 'chưa có biểu thức');
      try { new Function('json', 'status', 'text', 'headers', 'prev', `return (${expr});`); } catch (e) { throw new Error(where + e.message); }
      return `  { label: ${label}, read: (r) => r,\n    test: ({ json, status, text, headers }, last) => { const prev = last === NONE ? undefined : last.json; return (${expr}); } },`;
    }
    let read;
    if (c.source === 'status') read = '(r) => r.status';
    else if (c.source === 'text') read = '(r) => r.text';
    else if (c.source === 'header') {
      const h = (c.path || '').trim().toLowerCase();
      if (!h) throw new Error(where + 'chưa có tên header');
      read = `(r) => r.headers[${js(h)}]`;
    } else {
      let path;
      try { path = parsePath(c.path); } catch (e) { throw new Error(where + e.message); }
      read = path.length ? `(r) => get(r.json, ${js(path)})` : '(r) => r.json';
    }
    const op = OP[c.op] ? c.op : 'eq';
    const raw = String(c.value ?? '');
    if (OP[op].value && !raw.trim() && op !== 'eq' && op !== 'ne') throw new Error(where + 'chưa có giá trị để so');
    let test;
    if (op === 'matches') {
      let r;
      try { r = parseRegex(raw); } catch (e) { throw new Error(where + 'regex sai: ' + e.message); }
      test = `(v) => v != null && new RegExp(${js(r.source)}, ${js(r.flags)}).test(typeof v === 'object' ? JSON.stringify(v) : String(v))`;
    } else {
      const x = js(op === 'contains' || op === 'notContains' ? (c.source === 'json' ? parseLiteral(raw) : raw) : parseLiteral(raw));
      test = {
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
        changed: '(v, prev) => prev !== NONE && !same(v, prev)',
      }[op];
    }
    return `  { label: ${label}, read: ${read}, test: ${test} },`;
  });
  return `[\n${lines.join('\n')}\n]`;
}

/** Helpers the conditions use; pasted as is into the snippet and evaluated as is by the sample tester. */
export const RUNTIME = `const NONE = Symbol('none');
  const get = (o, path) => path.reduce((v, k) => (v == null ? undefined
    : typeof k === 'number' && k < 0 && Array.isArray(v) ? v[v.length + k] : v[k]), o);
  const same = (a, b) => a === b
    || (a != null && b != null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b))
    || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));
  const has = (a, b) => (typeof a === 'string' ? a.includes(String(b))
    : Array.isArray(a) ? a.some((x) => same(x, b))
    : a != null && typeof a === 'object' ? Object.prototype.hasOwnProperty.call(a, b) : false);
  const num = (x) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() !== '' ? Number(x) : NaN);`;

/** Compiles the conditions as the snippet would (with `new Function`) for trying them on a sample response. */
export function compileConditions(conds) {
  return new Function(`${RUNTIME}\n  return { NONE, list: ${conditionsSource(conds)} };`)();
}

/** Response object the conditions see, from text + status (+ headers). */
export function responseOf(text, status = 200, headers = {}) {
  let json;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status, ok: status >= 200 && status < 300, headers, text, json };
}

/**
 * Runs compiled conditions against successive responses, keeping "previous" values like the snippet does.
 * Returns one result list per response.
 */
export function evaluate(compiled, responses, mode = 'all') {
  const prev = compiled.list.map(() => compiled.NONE);
  return responses.map((r) => {
    const results = compiled.list.map((c, i) => {
      let value, pass = false, error = '';
      try { value = c.read(r); pass = !!c.test(value, prev[i], r); } catch (e) { error = e.message; }
      prev[i] = value;
      return { label: c.label, value, pass, error };
    });
    const matched = results.length > 0 && (mode === 'any' ? results.some((x) => x.pass) : results.every((x) => x.pass));
    return { results, matched };
  });
}

// ---------- snippet ----------

export const WEBHOOKS = [
  { id: '', name: 'Không' },
  { id: 'ntfy', name: 'ntfy.sh (đẩy về điện thoại)', ph: 'https://ntfy.sh/ten-kenh-bi-mat' },
  { id: 'telegram', name: 'Telegram bot', ph: 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>' },
  { id: 'discord', name: 'Discord webhook', ph: 'https://discord.com/api/webhooks/…' },
  { id: 'slack', name: 'Slack webhook', ph: 'https://hooks.slack.com/services/…' },
  { id: 'json', name: 'URL tuỳ ý (POST JSON)', ph: 'https://…' },
];

const WEBHOOK_SEND = {
  ntfy: `fetch(url, { method: 'POST', body: msg, headers: { Title: 'poll ' + NAME, Tags: 'white_check_mark' } })`,
  telegram: `fetch(url + (url.includes('?') ? '&' : '?') + 'text=' + encodeURIComponent(msg))`,
  discord: `fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: msg }) })`,
  slack: `fetch(url, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ text: msg }) })`,
  json: `fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME, message: msg, json: r.json, status: r.status }) })`,
};

export const MIN_INTERVAL = 2;

/** ASCII name (it also goes into an ntfy header): accents removed, anything else becomes "-". */
export const safeName = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'api';

/** Body as code: pretty JSON when it is JSON, so it is easy to edit; otherwise the exact string. */
function bodySource(body) {
  if (body == null || body === '') return 'undefined';
  try {
    const v = JSON.parse(body);
    if (v !== null && typeof v === 'object') return 'JSON.stringify(' + JSON.stringify(v, null, 2).replace(/\n/g, '\n  ') + ')';
  } catch { /* not JSON */ }
  return js(body);
}

/**
 * Builds the console snippet.
 * opts: { request: { method, url, headers, body }, name, every (s), maxRuns, mode: 'all'|'any',
 *         onMatch: 'stop'|'continue', notify: { desktop, sound, title, webhook: { kind, url } }, conditions }
 * Returns { code, warnings, origin }; throws on an invalid condition.
 */
export function buildSnippet(opts) {
  const { request, conditions = [], notify = {} } = opts;
  const warnings = [];
  const name = safeName(opts.name);
  let every = Number(opts.every) || 10;
  if (every < MIN_INTERVAL) { warnings.push(`Khoảng cách tối thiểu là ${MIN_INTERVAL} giây, đã dùng ${MIN_INTERVAL} giây.`); every = MIN_INTERVAL; }
  const maxRuns = Math.max(0, Math.floor(Number(opts.maxRuns) || 0));
  const { kept, dropped } = splitHeaders(request.headers || []);
  if (dropped.some((h) => /^cookie$/i.test(h))) warnings.push('Đã bỏ header Cookie: trình duyệt tự gửi cookie của trang khi bạn dán snippet vào đúng trang đó.');
  const other = dropped.filter((h) => !/^cookie$/i.test(h));
  if (other.length) warnings.push('Trình duyệt tự đặt các header này nên đã bỏ: ' + other.join(', ') + '.');
  if (kept.some(([n]) => /^authorization$/i.test(n))) warnings.push('Snippet có header Authorization: đừng chia sẻ đoạn code này.');
  if (!conditions.length) warnings.push('Chưa có điều kiện: snippet chỉ gọi API và ghi kết quả ra console.');
  if (['GET', 'HEAD'].includes(request.method) && request.body) warnings.push(`Request ${request.method} không được có body, đã bỏ body.`);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) warnings.push(`Request ${request.method} có thể thay đổi dữ liệu trên máy chủ: kiểm tra kỹ trước khi cho chạy lặp.`);

  let origin = '';
  try { origin = new URL(request.url).origin; } catch { /* relative URL: runs on whatever page it is pasted in */ }

  const wh = notify.webhook && notify.webhook.kind && WEBHOOK_SEND[notify.webhook.kind] && (notify.webhook.url || '').trim()
    ? { kind: notify.webhook.kind, url: notify.webhook.url.trim() } : null;
  const hasBody = request.body && !['GET', 'HEAD'].includes(request.method);
  const headerObj = Object.fromEntries(kept);
  const headersSrc = kept.length ? JSON.stringify(headerObj, null, 2).replace(/\n/g, '\n    ') : '{}';

  const code = `// ── Hộp đồ nghề · Gọi API lặp: ${name} ──
// Dán vào Console (F12) của trang ${origin || 'gọi API này'} rồi Enter.
// Dừng: poll[${js(name)}].stop()   ·   Xem lần gọi cuối: poll[${js(name)}].last
(() => {
  const NAME = ${js(name)};
  const REQUEST = {
    url: ${js(request.url)},
    method: ${js(request.method)},
    headers: ${headersSrc},
    body: ${hasBody ? bodySource(request.body).replace(/\n/g, '\n  ') : 'undefined'},
  };
  const EVERY = ${every * 1000}; // ms giữa hai lần gọi (lỗi 429 / 5xx / mạng: tự giãn ra, tối đa 5 phút)
  const MAX_RUNS = ${maxRuns}; // 0 = không giới hạn
  const MODE = ${js(opts.mode === 'any' ? 'any' : 'all')}; // 'all': mọi điều kiện cùng đạt · 'any': chỉ cần một
  const ON_MATCH = ${js(opts.onMatch === 'continue' ? 'continue' : 'stop')}; // 'stop': dừng khi đạt · 'continue': chạy tiếp, báo lại khi đạt lần sau
  const NOTIFY = { desktop: ${!!notify.desktop}, sound: ${!!notify.sound}, title: ${!!notify.title} };
${wh ? `  const WEBHOOK = ${js(wh.url)};\n` : ''}
  ${RUNTIME}

  const CONDITIONS = ${conditionsSource(conditions).replace(/\n/g, '\n  ')};

  const log = (...a) => console.log('%c[poll ' + NAME + ']', 'color:#10b981;font-weight:bold', ...a);
  const reg = (window.poll ||= {});
  reg[NAME]?.stop?.('chạy lại');

  // Hẹn giờ trong Web Worker: tab ẩn vẫn gọi đúng nhịp hơn (trang chặn Worker thì dùng setTimeout)
  let worker = null;
  try { worker = new Worker(URL.createObjectURL(new Blob(['onmessage = (e) => setTimeout(() => postMessage(0), e.data)']))); } catch { /* CSP */ }
  let timer = 0, wake = null;
  const wait = (ms) => new Promise((ok) => {
    const done = () => { clearTimeout(timer); wake = null; ok(); };
    wake = done;
    timer = setTimeout(done, worker ? ms + 1500 : ms);
    if (worker) { worker.onmessage = done; worker.postMessage(ms); }
  });

  let audio = null;
  if (NOTIFY.sound) {
    try {
      audio = new AudioContext();
      if (audio.state === 'suspended') {
        log('Bấm vào trang một lần để cho phép phát tiếng báo.');
        addEventListener('pointerdown', () => audio.resume(), { once: true, capture: true });
      }
    } catch { audio = null; }
  }
  if (NOTIFY.desktop && 'Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission().then((p) => p !== 'granted' && log('Không có quyền thông báo, chỉ báo trong trang.'));
  }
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
  };
  let flash = 0;
  const flashTitle = (text) => {
    clearInterval(flash);
    const old = document.title;
    let on = false;
    flash = setInterval(() => { on = !on; document.title = on ? '🔔 ' + text : old; }, 800);
    const off = () => { clearInterval(flash); document.title = old; removeEventListener('focus', off); };
    addEventListener('focus', off);
    if (document.hasFocus()) setTimeout(off, 10000);
  };

  const notify = (results, r) => {
    const msg = '✅ ' + NAME + ': đạt điều kiện\\n' + results.map((x) => (x.pass ? '✓ ' : '✗ ') + x.label + ' → ' + show(x.value)).join('\\n');
    log(msg);
    if (NOTIFY.sound) beep();
    if (NOTIFY.title) flashTitle(NAME + ' đạt');
    if (NOTIFY.desktop && 'Notification' in window && Notification.permission === 'granted') {
      const n = new Notification('poll ' + NAME + ': đạt điều kiện', { body: msg.split('\\n').slice(1).join('\\n'), requireInteraction: true });
      n.onclick = () => { window.focus(); n.close(); };
    }
${wh ? `    const url = WEBHOOK;\n    ${WEBHOOK_SEND[wh.kind]}.catch((e) => log('Gửi webhook lỗi:', e.message));\n` : ''}  };
  const show = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > 80 ? s.slice(0, 79) + '…' : s; };

  const state = { runs: 0, last: null, results: [], stop: null };
  const prev = CONDITIONS.map(() => NONE);
  let stopped = false, wasMatch = false;

  const once = async () => {
    state.runs++;
    let r, retryAfter = 0;
    try {
      const res = await fetch(REQUEST.url, { method: REQUEST.method, headers: REQUEST.headers, body: REQUEST.body, credentials: 'include', cache: 'no-store' });
      const text = await res.text();
      let json;
      try { json = JSON.parse(text); } catch { /* not JSON */ }
      r = { status: res.status, ok: res.ok, headers: Object.fromEntries(res.headers), text, json };
      retryAfter = Number(res.headers.get('retry-after')) * 1000 || 0;
    } catch (e) {
      log('#' + state.runs, 'Lỗi mạng / CORS:', e.message);
      return { error: true };
    }
    state.last = r;
    state.results = CONDITIONS.map((c, i) => {
      let value, pass = false, error = '';
      try { value = c.read(r); pass = !!c.test(value, prev[i], r); } catch (e) { error = e.message; }
      prev[i] = value;
      return { label: c.label, value, pass, error };
    });
    const matched = state.results.length > 0 && (MODE === 'any' ? state.results.some((x) => x.pass) : state.results.every((x) => x.pass));
    log('#' + state.runs, 'HTTP ' + r.status, matched ? '✅ ĐẠT' : state.results.length ? '· chưa đạt' : '',
      Object.fromEntries(state.results.map((x) => [(x.pass ? '✓ ' : '✗ ') + x.label, x.error ? '⚠ ' + x.error : x.value])));
    if (matched && !wasMatch) notify(state.results, r);
    wasMatch = matched;
    if (matched && ON_MATCH === 'stop') stop('đạt điều kiện');
    return { error: r.status === 429 || r.status >= 500, retryAfter };
  };

  const stop = (why = 'dừng tay') => {
    if (stopped) return;
    stopped = true;
    wake?.();
    worker?.terminate();
    log('Đã dừng (' + why + ') sau ' + state.runs + ' lần gọi.');
  };
  state.stop = stop;
  reg[NAME] = state;

  (async () => {
    log('Bắt đầu: ' + REQUEST.method + ' ' + REQUEST.url + ' mỗi ' + EVERY / 1000 + ' giây' + (MAX_RUNS ? ', tối đa ' + MAX_RUNS + ' lần' : '') + '.');
    let delay = EVERY;
    while (!stopped) {
      const out = await once();
      if (stopped) break;
      if (MAX_RUNS && state.runs >= MAX_RUNS) { stop('đủ ' + MAX_RUNS + ' lần'); break; }
      delay = out.error ? Math.max(out.retryAfter, Math.min(delay * 2, Math.max(EVERY, 300000))) : EVERY;
      if (out.error) log('Chờ ' + Math.round(delay / 1000) + ' giây rồi thử lại.');
      await wait(delay);
    }
  })();
})();
`;
  return { code, warnings, origin };
}
