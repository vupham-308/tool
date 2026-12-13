// "Gọi API lặp" tab: builds a script that, on a timer, calls an API / downloads a page (from the target page's
// origin, with its cookies: no CORS, no backend) or reads the page that is open, checks conditions and acts:
// notify, click, save files and media, keep a log, run custom code. Output: DevTools console, Tampermonkey
// userscript, or a Node.js file to run without a browser. The script only holds the code of the features in use.

import { conditionsSource, extractsSource, helpersFor, parseRegex, recordsSource } from './pollConditions.js';
import { splitHeaders } from './pollRequest.js';
import { mediaBlock, panelBlock, zipBlock } from './pollRuntime.js';

export { parseCurl, parseFetch, parseRequest, shellWords, splitHeaders } from './pollRequest.js';
export {
  canQuant, compileConditions, conditionLabel, evaluate, fieldLines, fieldSample, listFields, OPS, suggestCondition, suggestRecord, parseLiteral, parsePath, parseRegex, PICKS, QUANTS, quantOf,
  readLabel, responseOf, SOURCES,
} from './pollConditions.js';
export { parsePicks, pickerScript } from './pollRuntime.js';

export const WEBHOOKS = [
  { id: '', name: 'Không' },
  { id: 'ntfy', name: 'ntfy.sh (đẩy về điện thoại)', ph: 'https://ntfy.sh/ten-kenh-bi-mat' },
  { id: 'telegram', name: 'Telegram bot', ph: 'https://api.telegram.org/bot<TOKEN>/sendMessage?chat_id=<CHAT_ID>' },
  { id: 'discord', name: 'Discord webhook', ph: 'https://discord.com/api/webhooks/…' },
  { id: 'slack', name: 'Slack webhook', ph: 'https://hooks.slack.com/services/…' },
  { id: 'json', name: 'URL tuỳ ý (POST JSON)', ph: 'https://…' },
];
const WEBHOOK_SEND = {
  ntfy: `fetch(WEBHOOK, { method: 'POST', body: msg, headers: { Title: 'poll ' + NAME, Tags: 'bell' } })`,
  telegram: `fetch(WEBHOOK + (WEBHOOK.includes('?') ? '&' : '?') + 'text=' + encodeURIComponent(msg))`,
  discord: `fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: msg.slice(0, 1900) }) })`,
  slack: `fetch(WEBHOOK, { method: 'POST', mode: 'no-cors', body: JSON.stringify({ text: msg }) })`,
  json: `fetch(WEBHOOK, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: NAME, message: msg, results: state.results, values: state.values, status: state.last?.status }) })`,
};

export const SAVES = [
  { id: '', name: 'Không lưu' },
  { id: 'response', name: 'Nội dung nhận được (API) / HTML trang' },
  { id: 'values', name: 'Giá trị điều kiện + ghi lại (JSON)' },
];
export const MEDIA_TYPES = [
  { id: 'img', name: 'Ảnh' },
  { id: 'video', name: 'Video' },
  { id: 'audio', name: 'Âm thanh' },
  { id: 'bg', name: 'Ảnh nền CSS' },
  { id: 'link', name: 'Link tới file media' },
];
export const MEDIA_DEFAULTS = {
  on: false, when: 'match', scope: 'body', types: ['img'], text: '', url: '', exts: '', minW: 100, minH: 100,
  onlyNew: true, naming: '{name}-{date}-{n}-{alt}.{ext}', zip: true, conc: 3, retries: 2,
};
export const GUARD_DEFAULTS = { auth: true, errors: 5, missing: 5 };

export const MIN_INTERVAL = 0.1; // seconds (100 ms)
export const MAX_HISTORY = 10000;

/** ASCII name (it also goes into an ntfy header and file names): accents removed, anything else becomes "-". */
export const safeName = (s) => (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .trim().replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'api';

/** "https://shop.vn/a/b" → "https://shop.vn/*" (for @match). */
export const matchPattern = (url) => { try { return new URL(url).origin + '/*'; } catch { return ''; } };

const js = (v) => JSON.stringify(v);
const indent = (s, pad) => s.replace(/\n/g, '\n' + pad);
const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
export const HOOK_VARS = ['r', 'json', 'text', 'doc', '$', '$$', 'results', 'values', 'vars', 'state', 'stop', 'notify', 'download', 'saveLog', 'saveMedia', 'click', 'sleep', 'log'];
const usesName = (code, v) => new RegExp(`(^|[^\\w$.])${v.replace(/\$/g, '\\$')}(?![\\w$])`).test(code);
const hhmm = (s) => { const m = String(s || '').match(/^(\d{1,2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };

// Node sets these itself or refuses them; the browser refuses more (pollRequest.splitHeaders).
const NODE_DROP = /^(:.*|host|content-length|connection|keep-alive|transfer-encoding|upgrade|expect|te|trailer)$/i;

/** Body as code: pretty JSON when it is JSON, so it is easy to edit; otherwise the exact string. */
function bodySource(body) {
  try {
    const v = JSON.parse(body);
    if (v !== null && typeof v === 'object') return 'JSON.stringify(' + JSON.stringify(v, null, 2) + ')';
  } catch { /* not JSON, or holds {{var}} outside strings */ }
  return js(body);
}

/** One request as an object literal; headers the runtime refuses are dropped (with warnings). */
function requestSource(request, env, warnings, label) {
  if (!request?.url) throw new Error(label + ': chưa có request');
  if (env === 'node' && !/^https?:\/\//i.test(request.url)) throw new Error(label + ': Node cần URL đầy đủ (https://…)');
  let kept, dropped;
  if (env === 'node') { kept = (request.headers || []).filter(([n]) => !NODE_DROP.test(n)); dropped = []; }
  else ({ kept, dropped } = splitHeaders(request.headers || []));
  if (dropped.some((h) => /^cookie$/i.test(h))) warnings.push(label + ': đã bỏ header Cookie, trình duyệt tự gửi cookie của trang khi bạn chạy script trên đúng trang đó.');
  const other = dropped.filter((h) => !/^cookie$/i.test(h));
  if (other.length) warnings.push(label + ': trình duyệt tự đặt các header này nên đã bỏ: ' + other.join(', ') + '.');
  if (kept.some(([n]) => /^(authorization|cookie)$/i.test(n))) warnings.push(label + ': script có header Authorization / Cookie, đừng chia sẻ đoạn code này.');
  const method = (request.method || 'GET').toUpperCase();
  if (['GET', 'HEAD'].includes(method) && request.body) warnings.push(`${label}: ${method} không được có body, đã bỏ body.`);
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) warnings.push(`${label}: ${method} có thể thay đổi dữ liệu trên máy chủ, kiểm tra kỹ trước khi cho chạy lặp.`);
  const hasBody = request.body != null && request.body !== '' && !['GET', 'HEAD'].includes(method);
  const src = `{
  url: ${js(request.url)},
  method: ${js(method)},
  headers: ${indent(kept.length ? JSON.stringify(Object.fromEntries(kept), null, 2) : '{}', '  ')},
  body: ${hasBody ? indent(bodySource(request.body), '  ') : 'undefined'},
}`;
  return { src, origin: (() => { try { return new URL(request.url).origin; } catch { return ''; } })(), placeholders: /\{\{\s*[\w.]+\s*\}\}/.test(request.url + JSON.stringify(kept) + (hasBody ? request.body : '')) };
}

/**
 * Builds the script. opts:
 *   target: 'api' | 'page'               call an API / download a page, or read the page that is open
 *   request: { method, url, headers, body }  (api)
 *   steps: [{ name, request, each, extracts: [{ name, source, path, pick, attr, expr }] }]  requests run first, giving {{vars}}
 *   name, every (s), jitter (%), timeout (s), maxRuns, mode: 'all'|'any', onMatch: 'stop'|'continue',
 *   streak (matches in a row), cooldown (s between alerts), hours: { from: 'HH:MM', to: 'HH:MM' }, startAt ('YYYY-MM-DDTHH:MM[:SS]' or 'HH:MM[:SS]' = next time the clock shows it),
 *   countdown: { far, near } (s between countdown lines while waiting for startAt; near = last minute)
 *   watchDom, background, panel, persist
 *   guard: { auth, errors, missing }
 *   conditions, records
 *   actions: { desktop, sound, title, webhook: { kind, url }, message, click, save, keepLog, logFormat, autoSave, onEach, onMatch }
 *   media: { on, when, scope, types, text, url, exts, minW, minH, onlyNew, naming, zip, conc, retries }
 *   output: 'console' | 'userscript' | 'node', match (userscript @match), minify
 * Returns { code, warnings, origin, file }; throws on invalid input.
 */
export function buildSnippet(opts) {
  const node = opts.output === 'node';
  const page = opts.target === 'page';
  if (node && page) throw new Error('Node.js chỉ dùng được với chế độ gọi API (không có trang để đọc).');
  const env = node ? 'node' : page ? 'page' : 'api';
  const browser = !node;
  const a = opts.actions || {};
  const conditions = opts.conditions || [];
  const records = opts.records || [];
  const warnings = [];
  const name = safeName(opts.name);
  const minify = !!opts.minify;
  const cm = (s) => (minify ? '' : ' // ' + s);

  let every = Number(opts.every) || 10;
  if (every < MIN_INTERVAL) { warnings.push(`Khoảng cách tối thiểu là ${MIN_INTERVAL * 1000} ms, đã dùng ${MIN_INTERVAL * 1000} ms.`); every = MIN_INTERVAL; }
  if (every < 1 && !page) warnings.push('Gọi dưới 1 giây một lần dễ bị máy chủ chặn (429) hoặc khoá tài khoản: chỉ nên dùng trong thời gian ngắn, vd. lúc mở bán.');
  const jitter = Math.min(50, Math.max(0, Number(opts.jitter) || 0)) / 100;
  const timeout = page ? 0 : Math.max(0, Number(opts.timeout) || 0);
  const maxRuns = Math.max(0, Math.floor(Number(opts.maxRuns) || 0));
  const streak = Math.max(1, Math.floor(Number(opts.streak) || 1));
  const cooldown = Math.max(0, Number(opts.cooldown) || 0);
  const background = browser && opts.background !== false;
  const watchDom = page && !!opts.watchDom;
  const panel = browser && !!opts.panel;
  const persist = !!opts.persist;
  const g = { ...GUARD_DEFAULTS, ...(opts.guard || {}) };
  const guard = { auth: !page && !!g.auth, errors: Math.max(0, Math.floor(Number(g.errors) || 0)), missing: Math.max(0, Math.floor(Number(g.missing) || 0)) };
  const from = hhmm(opts.hours?.from), to = hhmm(opts.hours?.to);
  const hours = from !== null && to !== null && from !== to ? [from, to] : null;
  if ((opts.hours?.from || opts.hours?.to) && !hours) warnings.push('Khung giờ chưa đúng dạng HH:MM, đã bỏ qua.');
  const startAt = (opts.startAt || '').trim();
  const startClock = /^\d{1,2}:\d{2}(:\d{2})?$/.test(startAt);
  if (startAt && !startClock && Number.isNaN(new Date(startAt).getTime())) throw new Error('Thời điểm bắt đầu không hợp lệ');
  const cd = opts.countdown || {};
  const cdFar = Math.max(1, Math.round(Number(cd.far) || 30));
  const cdNear = Math.max(1, Math.round(Number(cd.near) || 10));

  // ---- requests ----
  let origin = '', reqSrc = '', stepsSrc = '', fill = false;
  const steps = page ? [] : opts.steps || [];
  if (!page) {
    const main = requestSource(opts.request, env, warnings, 'Request chính');
    origin = main.origin;
    fill = main.placeholders;
    reqSrc = `  const REQUEST = ${indent(main.src, '  ')};`;
    if (steps.length) {
      const items = steps.map((s, i) => {
        const label = `Bước ${i + 1}${s.name ? ' "' + s.name + '"' : ''}`;
        const r = requestSource(s.request, env, warnings, label);
        fill ||= r.placeholders;
        if (!(s.extracts || []).length) warnings.push(label + ': chưa lấy biến nào từ kết quả.');
        return `    { name: ${js(s.name || 'bước ' + (i + 1))}, each: ${!!s.each}, request: ${indent(r.src, '    ')},\n      extract: ${extractsSource(s.extracts || [], label + ': ', env)} },`;
      });
      stepsSrc = `  const STEPS = [${cm('chạy trước request chính; lấy biến dùng như {{tên}}')}\n${items.join('\n')}\n  ];`;
      fill = true;
    }
  }

  // ---- conditions, recorded values ----
  const condSrc = conditionsSource(conditions, env);
  const recSrc = recordsSource(records, env);
  if (!conditions.length) warnings.push('Chưa có điều kiện: script chỉ kiểm tra và ghi kết quả' + (a.keepLog ? ' vào nhật ký.' : '.'));

  // ---- actions ----
  const hook = (code, label) => {
    const c = (code || '').trim();
    if (!c) return '';
    try { new AsyncFunction(...HOOK_VARS, c); } catch (e) { throw new Error(`Code "${label}": ${e.message}`); }
    if (node && /(^|[^\w$.])(doc|\$|\$\$|click|saveMedia)(?![\w$])/.test(c)) throw new Error(`Code "${label}": doc, $, $$, click, saveMedia cần trình duyệt`);
    return c;
  };
  const onEach = hook(a.onEach, 'mỗi lần kiểm tra');
  const onMatchCode = hook(a.onMatch, 'khi đạt');
  const hooks = onEach + '\n' + onMatchCode;
  const hooksUse = (v) => usesName(hooks, v);
  const wh = a.webhook?.kind && WEBHOOK_SEND[a.webhook.kind] && (a.webhook.url || '').trim() ? { kind: a.webhook.kind, url: a.webhook.url.trim() } : null;
  const clickSel = browser ? (a.click || '').trim() : '';
  if (node && (a.click || '').trim()) warnings.push('Node.js không có trang để bấm: đã bỏ "Bấm vào".');
  const save = SAVES.some((s) => s.id === a.save) ? a.save : '';
  const keepLog = !!a.keepLog || hooksUse('saveLog');
  const logFormat = a.logFormat === 'json' ? 'json' : 'csv';
  const sound = !!a.sound, desktop = browser && !!a.desktop, title = browser && !!a.title;
  if (node && (a.desktop || a.title)) warnings.push('Node.js chỉ báo bằng console, tiếng chuông terminal và webhook.');
  const message = (a.message || '').trim();

  // media
  const m = { ...MEDIA_DEFAULTS, ...(opts.media || {}) };
  const media = !!m.on || hooksUse('saveMedia');
  let mediaSrc = '';
  if (media) {
    if (node) throw new Error('Lưu media cần trình duyệt (Node không đọc được HTML).');
    const types = (Array.isArray(m.types) ? m.types : []).filter((t) => MEDIA_TYPES.some((x) => x.id === t));
    if (!types.length) throw new Error('Lưu media: chọn ít nhất một loại media');
    const scope = (m.scope || '').trim() || 'body';
    if (typeof document !== 'undefined') { try { document.createDocumentFragment().querySelector(scope); } catch { throw new Error('Lưu media: CSS selector vùng chứa sai'); } }
    const re = (text, label) => {
      if (!(text || '').trim()) return 'null';
      let r;
      try { r = parseRegex(text.trim()); } catch (e) { throw new Error(`Lưu media: ${label} sai: ${e.message}`); }
      return `new RegExp(${js(r.source)}, ${js(r.flags || 'i')})`;
    };
    const exts = String(m.exts || '').toLowerCase().split(/[\s,;]+/).map((x) => x.replace(/^\./, '').replace(/^jpeg$/, 'jpg')).filter(Boolean);
    mediaSrc = `  const MEDIA = {${cm('lưu media')}
    when: ${js(m.when === 'each' ? 'each' : 'match')},${cm("'match': khi đạt điều kiện · 'each': mỗi lần kiểm tra")}
    scope: ${js(scope)},${cm('vùng chứa (CSS selector)')}
    types: ${js(types)},
    text: ${re(m.text, 'chữ trong vùng')},${cm('chỉ vùng có chữ khớp')}
    url: ${re(m.url, 'lọc URL')},
    exts: ${js(exts)},
    minW: ${Math.max(0, Number(m.minW) || 0)}, minH: ${Math.max(0, Number(m.minH) || 0)},${cm('bỏ ảnh nhỏ hơn (khi biết kích thước)')}
    onlyNew: ${!!m.onlyNew},${cm('bỏ qua media đã lưu')}
    naming: ${js((m.naming || '').trim() || MEDIA_DEFAULTS.naming)},${cm('{name} {date} {time} {n} {i} {alt} {file} {ext} {host} {kind}')}
    conc: ${Math.min(8, Math.max(1, Number(m.conc) || 3))}, retries: ${Math.min(5, Math.max(0, Number(m.retries) || 0))},
  };`;
  }
  const zip = media && !!m.zip;

  const needSleep = media || hooksUse('sleep');
  const needDownload = !!save || keepLog || media || hooksUse('download');
  const needClick = browser && (!!clickSel || hooksUse('click'));
  const needNotify = true; // alerts from the guards and matches always go through notify (it at least logs)
  if (!sound && !desktop && !title && !wh && !clickSel && !save && !onMatchCode && !media && conditions.length) warnings.push('Chưa chọn cách báo hay hành động nào khi đạt: chỉ ghi ra console.');
  if (needDownload && browser && !minify) warnings.push('Lần đầu lưu file, trình duyệt có thể hỏi cho phép tải nhiều file từ trang này.');
  const usesDoc = !page && browser && (/(\bpick(All)?\(|r\.doc\b|[{,]\s*doc\b)/.test(condSrc + recSrc + stepsSrc) || media || /(^|[^\w$.])(doc|\$|\$\$)(?![\w$])/.test(hooks));

  const output = node ? 'node' : opts.output === 'userscript' ? 'userscript' : 'console';
  const match = (opts.match || '').trim() || (page ? '' : matchPattern(opts.request?.url));
  if (output === 'userscript' && !match) throw new Error('Userscript cần trang áp dụng (@match), vd. https://shop.vn/*');
  if (output === 'userscript' && opts.onMatch !== 'continue' && conditions.length && !persist) {
    warnings.push('Userscript chạy lại mỗi lần tải trang: bật "Nhớ trạng thái" để không báo lại điều đã báo.');
  }

  // ---- assemble ----
  const S = [];
  const add = (s) => { if (s) S.push(s); };
  const where = page ? 'của trang cần theo dõi' : origin ? `của trang ${origin}` : 'của trang có API này';
  if (output === 'console' && !minify) {
    add(`// ── Hộp đồ nghề · ${page ? 'Theo dõi trang' : 'Gọi API lặp'}: ${name} ──
// Dán vào Console (F12) ${where} rồi Enter.
// Điều khiển: poll[${js(name)}].stop() · .pause() · .resume() · .runNow() · .setEvery(giây)${keepLog ? ' · .saveLog()' : ''}${media ? ' · .saveMedia()' : ''}${persist ? ' · .reset()' : ''}`);
  }
  if (node) {
    if (!minify) {
      add(`// ── Hộp đồ nghề · Gọi API lặp: ${name} (Node.js 18+) ──
// Lưu thành poll-${name}.mjs rồi chạy:  node poll-${name}.mjs     (Ctrl+C để dừng)
// File (nhật ký, nội dung lưu, trạng thái) nằm trong thư mục ./poll-${name}/`);
    }
    add(`import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';\nimport { join } from 'node:path';`);
  }
  add(`(() => {
  const NAME = ${js(name)};`);
  add(reqSrc);
  add(stepsSrc);
  add(`  let EVERY = ${Math.round(every * 1000)};${cm('ms giữa hai lần ' + (page ? 'kiểm tra' : 'gọi (lỗi 429 / 5xx / mạng: tự giãn, tối đa 5 phút)'))}`);
  add(`  const dur = (ms) => (ms < 1000 ? ms + ' ms' : ms % 60000 ? ms / 1000 + ' giây' : ms / 60000 + ' phút');`);
  if (jitter) add(`  const JITTER = ${jitter};${cm('lệch ngẫu nhiên ±' + Math.round(jitter * 100) + '% để nhịp không đều')}`);
  if (timeout) add(`  const TIMEOUT = ${timeout * 1000};${cm('ms, quá thì huỷ request')}`);
  add(`  const MAX_RUNS = ${maxRuns};${cm('0 = không giới hạn')}`);
  if (conditions.length > 1) add(`  const MODE = ${js(opts.mode === 'any' ? 'any' : 'all')};${cm("'all': mọi điều kiện cùng đạt · 'any': chỉ cần một")}`);
  if (streak > 1) add(`  const STREAK = ${streak};${cm('phải đạt từng ấy lần liên tiếp mới tính là đạt')}`);
  add(`  const ON_MATCH = ${js(opts.onMatch === 'continue' ? 'continue' : 'stop')};${cm("'stop': dừng khi đạt · 'continue': chạy tiếp, báo lại khi đạt lần sau")}`);
  if (cooldown) add(`  const COOLDOWN = ${cooldown * 1000};${cm('ms tối thiểu giữa hai lần báo')}`);
  if (hours) add(`  const HOURS = [${hours[0]}, ${hours[1]}];${cm(`chỉ chạy từ ${opts.hours.from} tới ${opts.hours.to} (phút trong ngày)`)}`);
  if (startAt) {
    add(`  const START_AT = ${js(startAt)};${cm(startClock ? 'giờ máy chạy script; chỉ có giờ = lần tới đồng hồ chỉ giờ này (hôm nay, hoặc mai nếu đã qua)' : 'giờ máy chạy script')}`);
    add(`  const COUNTDOWN = [${cdFar * 1000}, ${cdNear * 1000}];${cm('ms giữa hai dòng đếm ngược khi chờ: bình thường / trong 1 phút cuối')}`);
  }
  add(`  const GUARD = { auth: ${guard.auth}, errors: ${guard.errors}, missing: ${guard.missing} };${cm('báo khi: hết phiên đăng nhập · lỗi N lần liền · không thấy element N lần liền (0 = tắt)')}`);
  if (wh) add(`  const WEBHOOK = ${js(wh.url)};`);
  if (message) add(`  const MESSAGE = ${js(message)};${cm('{all} {name} {n} {time} {url} {status} {tên giá trị}')}`);
  if (clickSel) add(`  const CLICK = ${js(clickSel)};${cm('bấm element này khi đạt')}`);
  if (keepLog) add(`  const LOG_FORMAT = ${js(logFormat)};${cm(`'csv' | 'json' · giữ tối đa ${MAX_HISTORY} dòng`)}`);
  add(mediaSrc);
  if (node) add(`  const DIR = 'poll-' + NAME;`);
  add('');
  add(`  const NONE = Symbol('none');`);
  add('  ' + helpersFor(condSrc + recSrc + stepsSrc));
  add(`  const CONDITIONS = ${indent(condSrc, '  ')};`);
  if (records.length) add(`  const RECORDS = ${indent(recSrc, '  ')};`);

  add(node ? `
  const log = (...a) => console.log('[' + new Date().toLocaleTimeString() + ' ' + NAME + ']', ...a);` : `
  const log = (...a) => console.log('%c[poll ' + NAME + ']', 'color:#10b981;font-weight:bold', ...a);`);
  add(`  const show = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s === undefined ? 'undefined' : s.length > 80 ? s.slice(0, 79) + '…' : s; };`);
  if (browser) add(`  const reg = (window.poll ||= {});\n  reg[NAME]?.stop?.('chạy lại');`);
  add(`  const state = { runs: 0, last: null, results: [], values: {}, matched: false, paused: false, nextAt: 0${keepLog ? ', history: []' : ''} };
  const vars = {};
  let stopped = false, wasMatch = false, run = 0, lastNotify = 0, errStreak = 0, missStreak = 0;
  let last = CONDITIONS.map(() => NONE), first = CONDITIONS.map(() => NONE), prevR;`);

  if (node && (needDownload || persist)) add(`  mkdirSync(DIR, { recursive: true });`);
  if (persist) {
    add(node ? `
  // Nhớ trạng thái giữa các lần chạy (thư mục poll-NAME/state.json)
  const STATE_FILE = join(DIR, 'state.json');
  let saved = {};
  try { saved = JSON.parse(readFileSync(STATE_FILE, 'utf8')); } catch { /* lần đầu */ }
  const store = (x) => { try { writeFileSync(STATE_FILE, JSON.stringify(x)); } catch (e) { log('Không lưu được trạng thái:', e.message); } };
  const forget = () => { try { writeFileSync(STATE_FILE, '{}'); } catch { /* ignore */ } };` : `
  // Nhớ trạng thái qua các lần tải trang (localStorage của trang này)
  const KEY = 'hdn-poll:' + NAME;
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* lần đầu */ }
  const store = (x) => { try { localStorage.setItem(KEY, JSON.stringify(x)); } catch (e) { log('Không lưu được trạng thái:', e.message); } };
  const forget = () => localStorage.removeItem(KEY);`);
    add(`  const LABELS = CONDITIONS.map((c) => c.label).join('|');
  if (saved.labels === LABELS) {
    wasMatch = !!saved.wasMatch; lastNotify = saved.lastNotify || 0; run = saved.run || 0;
    last = (saved.last || []).length === CONDITIONS.length ? saved.last.map((x) => (x ? x.v : NONE)) : last;
    first = (saved.first || []).length === CONDITIONS.length ? saved.first.map((x) => (x ? x.v : NONE)) : first;
    ${keepLog ? 'state.history = saved.history || [];\n    ' : ''}if (saved.runs) log('Tiếp tục từ trạng thái đã lưu (' + saved.runs + ' lần trước, ' + (wasMatch ? 'đang đạt' : 'chưa đạt') + ').');
    state.runs = saved.runs || 0;
  }
  const keep = (x) => (x === NONE || x === undefined ? null : { v: x });
  const persist = () => store({ labels: LABELS, wasMatch, lastNotify, run, runs: state.runs, last: last.map(keep), first: first.map(keep)${keepLog ? ', history: state.history.slice(-2000)' : ''}${media ? ', seen: [...seen].slice(-5000)' : ''} });`);
  }

  if (fill) {
    add(`  const fill = (s, n) => (typeof s !== 'string' ? s : s.replace(/\\{\\{\\s*([\\w.]+)\\s*\\}\\}/g, (all, k) => {
    if (k === 'n') return n;
    if (k === 'ts') return Date.now();
    if (k === 'now') return new Date().toISOString();
    if (k === 'date') return new Date().toISOString().slice(0, 10);
    if (k === 'rand') return Math.random().toString(36).slice(2, 10);
    return k in vars ? (typeof vars[k] === 'object' ? JSON.stringify(vars[k]) : vars[k]) : all;
  }));`);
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
  if (needSleep) add(`  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));`);
  if (hours) {
    add(`  const inHours = () => { const d = new Date(), m = d.getHours() * 60 + d.getMinutes(); return HOURS[0] < HOURS[1] ? m >= HOURS[0] && m < HOURS[1] : m >= HOURS[0] || m < HOURS[1]; };`);
  }

  if (sound && browser) {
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
      const o = audio.createOscillator(), gn = audio.createGain(), at = audio.currentTime + t;
      o.frequency.value = 880;
      gn.gain.setValueAtTime(0.25, at);
      gn.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
      o.connect(gn).connect(audio.destination);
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
    log(msg);${sound ? (node ? "\n    process.stdout.write('\\x07');" : '\n    beep();') : ''}${title ? "\n    flashTitle(NAME + ': ' + msg.split('\\n')[0].replace(/^\\W+/, '').slice(0, 40));" : ''}${desktop ? `
    if ('Notification' in window && Notification.permission === 'granted') {
      const n = new Notification('poll ' + NAME, { body: msg, requireInteraction: true });
      n.onclick = () => { window.focus(); n.close(); };
    }` : ''}${wh ? `\n    ${WEBHOOK_SEND[wh.kind]}.catch((e) => log('Gửi webhook lỗi:', e.message));` : ''}
  };
  const warned = new Set();
  const alertOnce = (key, msg) => { if (!warned.has(key)) { warned.add(key); notify('⚠ ' + NAME + ': ' + msg); } };
  const message = () => {
    const lines = [...state.results.map((x) => (x.pass ? '✓ ' : '✗ ') + x.label + ' → ' + show(x.value)),
      ...Object.entries(state.values).map(([k, v]) => '• ' + k + ': ' + show(v))].join('\\n');${message ? `
    const ctx = { all: lines, name: NAME, n: state.runs, time: new Date().toLocaleString(), url: ${page ? 'location.href' : 'state.last?.url || REQUEST.url'}, status: state.last?.status ?? '',
      ...Object.fromEntries(state.results.map((x) => [x.label, x.value])), ...state.values };
    return MESSAGE.replace(/\\{([^{}]+)\\}/g, (all, k) => (k in ctx ? (typeof ctx[k] === 'string' || typeof ctx[k] === 'number' ? ctx[k] : JSON.stringify(ctx[k])) : all));` : `
    return '✅ ' + NAME + ': đạt điều kiện\\n' + lines;`}
  };`);
  }
  if (needDownload) {
    add(`
  const stamp = () => new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);`);
    add(node ? `  const download = async (data, file) => {
    const p = join(DIR, file);
    writeFileSync(p, typeof data === 'string' ? data : data instanceof Uint8Array ? data : Buffer.from(await data.arrayBuffer()));
    log('Đã lưu ' + p);
  };` : `  const download = (data, file, type = 'text/plain') => {
    const el = document.createElement('a');
    el.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: type + ';charset=utf-8' }));
    el.download = file;
    el.style.display = 'none';
    document.documentElement.appendChild(el);
    el.click();
    el.remove();
    setTimeout(() => URL.revokeObjectURL(el.href), 60000);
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
    return download('\\ufeff' + [cols.map(cell).join(','), ...rows.map((row) => cols.map((k) => cell(row[k])).join(','))].join('\\r\\n'), NAME + '-log-' + stamp() + '.csv', 'text/csv');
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
  if (zip) add(zipBlock);
  if (media) add(mediaBlock({ zip, persist }));
  if (onEach || onMatchCode) {
    const ctxNames = HOOK_VARS.filter((v) => usesName(hooks, v));
    const fn = (id, code, label) => code && `  // ${label}: JS tuỳ ý (có await). Dùng được: ${HOOK_VARS.filter((v) => browser || !['doc', '$', '$$', 'click', 'saveMedia'].includes(v)).join(', ')}
  const ${id} = async ({ ${ctxNames.join(', ')} }) => {
    ${indent(code, '    ')}
  };`;
    add(fn('onEachHook', onEach, 'Mỗi lần kiểm tra'));
    add(fn('onMatchHook', onMatchCode, 'Khi đạt điều kiện'));
    const provided = ['state', 'stop', 'log', 'vars', 'notify', ...(needDownload ? ['download'] : []), ...(keepLog ? ['saveLog'] : []), ...(media ? ['saveMedia'] : []), ...(needClick ? ['click'] : []), ...(needSleep ? ['sleep'] : [])];
    add(`  const runHook = async (fn, label, r) => {
    try {
      await fn({ r, json: r.json, get text() { return r.text; }${browser ? `, get doc() { return r.doc; },
        $: (s) => r.doc?.querySelector(s), $$: (s) => [...(r.doc?.querySelectorAll(s) ?? [])]` : ''},
        results: state.results, values: state.values, ${provided.join(', ')} });
    } catch (e) { log('Lỗi trong code "' + label + '":', e); }
  };`);
  }
  if (panel) add(panelBlock({ keepLog, media }));

  // what one check sees
  if (!page) {
    const F = (x) => (fill ? `fill(${x}, n)` : x);
    add(`
  const send = async (req, n) => {
    const res = await fetch(${F('req.url')}, {
      method: req.method, headers: ${fill ? 'Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, fill(v, n)]))' : 'req.headers'}, body: ${F('req.body')},${browser ? " credentials: 'include', cache: 'no-store'," : ''}${timeout ? ' signal: AbortSignal.timeout(TIMEOUT),' : ''}
    });
    const text = await res.text();
    let json${usesDoc ? ', doc' : ''};
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, ok: res.ok, url: res.url || req.url, redirected: res.redirected, headers: Object.fromEntries(res.headers), text, json, vars${usesDoc ? `,
      get doc() { return (doc ??= new DOMParser().parseFromString(text, 'text/html')); }` : ''} };
  };`);
    if (steps.length) {
      add(`  let stepsDone = false;
  const runSteps = async (n, force) => {
    for (const s of STEPS) {
      if (!s.each && stepsDone && !force) continue;
      const r = await send(s.request, n);
      if (!r.ok) throw new Error('bước "' + s.name + '" trả HTTP ' + r.status);
      for (const x of s.extract) {
        const v = x.read(r);
        if (v === undefined) throw new Error('bước "' + s.name + '" không lấy được biến ' + x.name);
        vars[x.name] = v;
      }
    }
    stepsDone = true;
  };`);
    }
    add(`  const fetchOnce = async (n) => {
    try {${steps.length ? '\n      await runSteps(n);' : ''}
      let r = await send(REQUEST, n);${steps.length ? `
      if (r.status === 401 || r.status === 403) { log('HTTP ' + r.status + ': chạy lại các bước trước rồi thử lại.'); await runSteps(n, true); r = await send(REQUEST, n); }` : ''}
      return { r, error: r.status === 429 || r.status >= 500, retryAfter: Number(r.headers['retry-after']) * 1000 || 0 };
    } catch (e) {
      return { failed: e.name === 'TimeoutError' ? 'quá thời gian chờ' : ${browser ? "'lỗi mạng / CORS: '" : "'lỗi mạng: '"} + e.message };
    }
  };`);
  } else {
    add(`
  const snapshot = () => ({ doc: document, url: location.href, vars, get text() { return document.body.innerText; } });`);
  }

  // one check
  const histRow = keepLog ? `
      state.history.push({ '#': r.n, time: new Date().toISOString(),${page ? '' : ' status: r.status,'} matched,
        ...Object.fromEntries(state.results.map((x) => [x.label, x.error ? '⚠ ' + x.error : x.value])), ...state.values });
      if (state.history.length > ${MAX_HISTORY}) state.history.shift();` : '';
  const ext = `r.json !== undefined ? '.json' : /^\\s*</.test(r.text) ? '.html' : '.txt'`;
  const saveAct = save === 'response'
    ? (page ? `\n        download('<!DOCTYPE html>\\n' + document.documentElement.outerHTML, NAME + '-' + stamp() + '.html', 'text/html');`
      : `\n        ${node ? 'await ' : ''}download(r.text, NAME + '-' + stamp() + (${ext}), r.headers['content-type'] || 'text/plain');`)
    : save === 'values' ? `\n        ${node ? 'await ' : ''}download(JSON.stringify({ time: new Date().toISOString(), results: state.results, values: state.values }, null, 2), NAME + '-' + stamp() + '.json', 'application/json');` : '';
  const matchedExpr = conditions.length > 1 ? "(MODE === 'any' ? state.results.some((x) => x.pass) : state.results.every((x) => x.pass))" : 'state.results.every((x) => x.pass)';
  add(`
  const trackErrors = (bad, why) => {
    if (!GUARD.errors) return;
    if (!bad) { errStreak = 0; warned.delete('errors'); return; }
    if (++errStreak >= GUARD.errors) alertOnce('errors', errStreak + ' lần liền gặp lỗi (' + why + '). Kiểm tra lại trang / API.');
  };
  let busy = false;
  const check = async (r, httpError) => {
    if (busy || stopped) return;
    busy = true;
    try {
      r.n = ++state.runs;
      state.last = r;
      state.results = CONDITIONS.map((c, i) => {
        let value, pass = false, error = '';
        try { value = c.read(r, prevR); pass = !!c.test(value, last[i], first[i]); } catch (e) { error = e.message; }
        last[i] = value;
        if (first[i] === NONE && value !== undefined) first[i] = value;
        return { label: c.label, value, pass, error };
      });${records.length ? `
      state.values = Object.fromEntries(RECORDS.map((c) => { try { return [c.label, c.read(r, prevR)]; } catch (e) { return [c.label, '⚠ ' + e.message]; } }));` : ''}
      prevR = r;
      const raw = state.results.length > 0 && ${matchedExpr};
      run = raw ? run + 1 : 0;
      const matched = raw && run >= ${streak > 1 ? 'STREAK' : '1'};
      state.matched = matched;
      log('#' + r.n${page ? '' : ", 'HTTP ' + r.status"}, matched ? '✅ ĐẠT' : raw ? '… đạt ' + run + '/${streak > 1 ? "' + STREAK + '" : '1'} lần liền' : state.results.length ? '· chưa đạt' : '',
        { ...Object.fromEntries(state.results.map((x) => [(x.pass ? '✓ ' : '✗ ') + x.label, x.error ? '⚠ ' + x.error : x.value])), ...state.values });
      trackErrors(httpError || state.results.some((x) => x.error), httpError ? 'HTTP ' + r.status : 'điều kiện lỗi');
      if (GUARD.missing) {
        const empty = (v) => v === undefined || (Array.isArray(v) && !v.length);
        const gone = [...CONDITIONS.filter((c, i) => c.el && empty(state.results[i].value)).map((c) => c.label)${records.length ? `,
          ...RECORDS.filter((c) => c.el && empty(state.values[c.label])).map((c) => c.label)` : ''}];
        if (!gone.length) { missStreak = 0; warned.delete('missing'); }
        else if (++missStreak >= GUARD.missing) alertOnce('missing', missStreak + ' lần liền không thấy element: ' + gone.join(', ') + '. Selector có thể đã đổi.');
      }${histRow}${onEach ? `
      await runHook(onEachHook, 'mỗi lần kiểm tra', r);` : ''}${media ? `
      if (MEDIA.when === 'each') await saveMedia(r);` : ''}
      if (matched && !wasMatch) {${cooldown ? `
        if (Date.now() - lastNotify < COOLDOWN) log('Đạt, nhưng chưa hết thời gian giãn cách nên không báo.');
        else {` : `
        {`}
          lastNotify = Date.now();
          notify(message());${clickSel ? '\n          click(CLICK);' : ''}${saveAct.replace(/\n {8}/g, '\n          ')}${media ? `
          if (MEDIA.when === 'match') await saveMedia(r);` : ''}${onMatchCode ? `
          await runHook(onMatchHook, 'khi đạt', r);` : ''}
        }
      }
      wasMatch = matched;
    } finally {
      busy = false;
    }${persist ? '\n    persist();' : ''}${panel ? '\n    panel.record();' : ''}
    if (state.matched && ON_MATCH === 'stop') stop('đạt điều kiện');
    else if (MAX_RUNS && state.runs >= MAX_RUNS) stop('đủ ' + MAX_RUNS + ' lần');
  };`);

  add(`
  ${watchDom ? 'let mo = null;\n  ' : ''}let force = false;
  const stop = (why = 'dừng tay') => {
    if (stopped) return;
    stopped = true;
    wake?.();${background ? '\n    worker?.terminate();' : ''}${watchDom ? '\n    mo?.disconnect();' : ''}${panel ? '\n    clearInterval(tick);\n    panel.update();' : ''}
    log('Đã dừng (' + why + ') sau ' + state.runs + ' lần kiểm tra.');${keepLog && a.autoSave ? '\n    if (state.history.length) saveLog();' : ''}${persist ? '\n    persist();' : ''}
  };
  Object.assign(state, {
    stop,
    pause: () => { state.paused = true; log('Tạm dừng. Tiếp tục: poll[' + JSON.stringify(NAME) + '].resume()');${panel ? ' panel.update();' : ''} },
    resume: () => { state.paused = false; log('Tiếp tục.'); force = true; wake?.(); },
    runNow: () => { force = true; wake?.(); },
    setEvery: (s) => { EVERY = Math.max(${MIN_INTERVAL * 1000}, Math.round(s * 1000)); log('Nhịp mới: ' + dur(EVERY) + '.'); wake?.(); },${persist ? `
    reset: () => { forget(); wasMatch = false; run = 0; lastNotify = 0; last = last.map(() => NONE); first = first.map(() => NONE);${keepLog ? ' state.history = [];' : ''}${media ? ' seen.clear();' : ''} log('Đã xoá trạng thái đã lưu.'); },` : ''}
  });${browser ? '\n  reg[NAME] = state;' : `\n  process.on('SIGINT', () => { stop('Ctrl+C'); setTimeout(() => process.exit(0), 300); });`}`);

  const due = `force || (!state.paused${hours ? ' && inHours()' : ''})`;
  // Waiting for START_AT: one line every COUNTDOWN[0] ms, every COUNTDOWN[1] ms in the last minute (lines land on the minute mark)
  const startWait = startAt ? `
    const startTime = ${startClock ? `(() => {
      const [h, m, s = 0] = START_AT.split(':').map(Number), d = new Date();
      d.setHours(h, m, s, 0);
      if (d <= Date.now()) d.setDate(d.getDate() + 1);
      return d.getTime();
    })()` : 'new Date(START_AT).getTime()'};
    if (startTime > Date.now()) {
      const two = (x) => String(x).padStart(2, '0');
      const clock = (t) => { const d = new Date(t); return two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };
      const span = (ms) => { const t = Math.ceil(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, s = t % 60;
        return (h ? h + ' giờ ' : '') + (h || m ? m + ' phút ' : '') + s + ' giây'; };
      log('Chờ tới ' + new Date(startTime).toLocaleString() + ' mới bắt đầu (runNow() để chạy ngay).');
      state.nextAt = startTime;${panel ? '\n      panel.update();' : ''}
      for (let left; !stopped && !force && (left = startTime - Date.now()) > 0;) {
        log('⏳ ' + clock(Date.now()) + ' · còn ' + span(left) + ' tới ' + clock(startTime));
        await wait(left > 60000 ? Math.min(COUNTDOWN[0], left - 60000) || COUNTDOWN[0] : Math.min(COUNTDOWN[1], left));
      }
      if (!stopped) log('🚀 ' + clock(Date.now()) + ' · bắt đầu chạy.');
    }` : '';
  const idle = hours ? `
        if (!state.paused && !outLogged) { outLogged = true; log('Ngoài khung giờ chạy, tạm nghỉ.'); }` : '';
  const sched = (d) => `
      state.nextAt = Date.now() + ${jitter ? `Math.round(${d} * (1 + (Math.random() * 2 - 1) * JITTER))` : d};${panel ? '\n      panel.update();' : ''}
      await wait(state.nextAt - Date.now());`;
  if (!page) {
    add(`
  (async () => {
    log('Bắt đầu: ' + REQUEST.method + ' ' + REQUEST.url + ' mỗi ' + dur(EVERY) + (MAX_RUNS ? ', tối đa ' + MAX_RUNS + ' lần' : '') + '.');${startWait}
    let delay = EVERY${hours ? ', outLogged = false' : ''};
    while (!stopped) {
      if (${due}) {
        force = false;${hours ? ' outLogged = false;' : ''}
        const out = await fetchOnce(state.runs + 1);
        if (stopped) break;
        const r = out.r;
        if (GUARD.auth && r && (r.status === 401 || r.status === 403 || (r.redirected && /log-?in|sign-?in|dang-?nhap|auth|sso/i.test(r.url)))) {
          state.runs++;
          alertOnce('auth', 'có vẻ đã hết phiên đăng nhập (HTTP ' + r.status + (r.redirected ? ', chuyển tới ' + r.url : '') + '). Đăng nhập lại rồi chạy lại script.');
          stop('hết phiên đăng nhập');
          break;
        }
        if (out.failed) {
          state.runs++;
          log('#' + state.runs, out.failed);
          trackErrors(true, out.failed);${panel ? '\n          panel.update();' : ''}
          if (MAX_RUNS && state.runs >= MAX_RUNS) { stop('đủ ' + MAX_RUNS + ' lần'); break; }
        } else await check(r, out.error);
        if (stopped) break;
        delay = out.failed || out.error ? Math.max(out.retryAfter || 0, Math.min(delay * 2, Math.max(EVERY, 300000))) : EVERY;
        if (out.failed || out.error) log('Chờ ' + Math.round(delay / 1000) + ' giây rồi thử lại.');
      } else {
        delay = EVERY;${idle}
      }${sched('delay')}
    }
  })();`);
  } else {
    add(`
  (async () => {
    log('Bắt đầu theo dõi ' + location.href + ' mỗi ' + dur(EVERY)${watchDom ? " + ' và mỗi khi trang thay đổi'" : ''} + '.');${startWait}${watchDom ? `
    let t = 0;
    mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(() => (!state.paused${hours ? ' && inHours()' : ''}) && check(snapshot()), 300); });
    mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });` : ''}${hours ? '\n    let outLogged = false;' : ''}
    while (!stopped) {
      if (${due}) {
        force = false;${hours ? ' outLogged = false;' : ''}
        await check(snapshot());
        if (stopped) break;
      }${hours ? ` else {${idle}
      }` : ''}${sched('EVERY')}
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
// @description  ${page ? 'Theo dõi trang' : 'Gọi API lặp'}, báo khi đạt điều kiện
// @match        ${match}
// @grant        none
// @run-at       document-idle
// ==/UserScript==
${minify ? '' : `// Cài bằng Tampermonkey / Violentmonkey: Create a new script → dán đè toàn bộ → Save.\n// Điều khiển trong Console: poll[${js(name)}].stop() · .pause() · .resume() · .runNow()\n`}${code}`;
  }
  return { code: code + '\n', warnings, origin: page ? '' : origin, file: node ? `poll-${name}.mjs` : output === 'userscript' ? `poll-${name}.user.js` : `poll-${name}.js` };
}
