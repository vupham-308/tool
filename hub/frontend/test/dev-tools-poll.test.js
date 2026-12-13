// Dev tool "Gọi API lặp": request parsing, conditions, generated console snippet:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildSnippet, compileConditions, evaluate, parseCurl, parseFetch, parseLiteral, parsePath, parseRequest, responseOf, safeName, shellWords,
} from '../src/dev-tools/pollSnippet.js';

test('shell words: quotes, $\'…\', escapes, line continuations', () => {
  assert.deepEqual(shellWords(`curl 'a b' "c \\"d\\" $x" $'e\\nf\\x41\\u00e9' g\\ h \\\n  -s`), ['curl', 'a b', 'c "d" $x', 'e\nfAé', 'g h', '-s']);
  assert.throws(() => shellWords(`curl 'oops`), /đóng/);
});

test('cURL (bash) from Chrome: method, headers, body; -d implies POST', () => {
  const r = parseCurl(`curl 'https://api.example.com/v1/orders/42' \\
  -H 'accept: application/json' \\
  -H 'authorization: Bearer abc' \\
  -b 'sid=xyz' \\
  --data-raw '{"q":"x"}' \\
  --compressed`);
  assert.equal(r.method, 'POST');
  assert.equal(r.url, 'https://api.example.com/v1/orders/42');
  assert.equal(r.body, '{"q":"x"}');
  assert.deepEqual(r.headers, [['accept', 'application/json'], ['authorization', 'Bearer abc'], ['Cookie', 'sid=xyz'], ['Content-Type', 'application/x-www-form-urlencoded']]);
});

test('cURL (cmd) from Chrome: ^ escapes are undone', () => {
  const r = parseCurl('curl ^"https://x.vn/api?a=1^&b=2^" ^\n  -H ^"content-type: application/json^" ^\n  --data-raw ^"^{^\\^"id^\\^":5^}^"');
  assert.equal(r.url, 'https://x.vn/api?a=1&b=2');
  assert.equal(r.body, '{"id":5}');
  assert.equal(r.method, 'POST');
});

test('cURL options: -X attached, -u, -G, --data-urlencode, --json, --url', () => {
  assert.equal(parseCurl('curl -XPUT https://a.b/c').method, 'PUT');
  assert.deepEqual(parseCurl('curl -u user:pá https://a.b').headers, [['Authorization', 'Basic ' + Buffer.from('user:pá').toString('base64')]]);
  const g = parseCurl('curl -G https://a.b/s --data-urlencode "q=xin chào" -d n=1');
  assert.equal(g.method, 'GET');
  assert.equal(g.url, 'https://a.b/s?q=xin%20ch%C3%A0o&n=1');
  const j = parseCurl(`curl --json '{"a":1}' --url=https://a.b/j`);
  assert.equal(j.method, 'POST');
  assert.deepEqual(j.headers, [['Content-Type', 'application/json'], ['Accept', 'application/json']]);
  assert.throws(() => parseCurl('curl -s'), /URL/);
});

test('Copy as fetch, bare URL, garbage', () => {
  const f = parseFetch(`fetch("https://a.b/api", {
  "headers": { "accept": "*/*", "x-token": "t" },
  "body": "{\\"a\\":1}",
  "method": "POST",
  "mode": "cors",
  "credentials": "include"
});`);
  assert.deepEqual(f, { method: 'POST', url: 'https://a.b/api', headers: [['accept', '*/*'], ['x-token', 't']], body: '{"a":1}' });
  assert.deepEqual(parseRequest('fetch("https://a.b/x");').method, 'GET');
  assert.deepEqual(parseRequest(' https://a.b/x?y=1 '), { method: 'GET', url: 'https://a.b/x?y=1', headers: [], body: null });
  assert.throws(() => parseRequest('hello'), /curl/);
});

test('paths and literals', () => {
  assert.deepEqual(parsePath('$.data.items[0]["a.b"].c'), ['data', 'items', 0, 'a.b', 'c']);
  assert.deepEqual(parsePath('items[-1]'), ['items', -1]);
  assert.deepEqual(parsePath(''), []);
  assert.throws(() => parsePath('a..b'));
  assert.throws(() => parsePath('a[x]'));
  assert.equal(parseLiteral('42'), 42);
  assert.equal(parseLiteral('true'), true);
  assert.equal(parseLiteral('"42"'), '42');
  assert.equal(parseLiteral('DONE'), 'DONE');
  assert.equal(parseLiteral('42abc'), '42abc');
});

const run = (conds, responses, mode) => evaluate(compileConditions(conds), responses, mode);
const body = { data: { status: 'DONE', price: '120', items: [{ id: 1, stock: 0 }, { id: 2, stock: 3 }], tags: ['a', 'b'] } };
const res = responseOf(JSON.stringify(body), 200, { 'x-left': '7' });

test('conditions: compare, contains, regex, exists, header, status, js', () => {
  const [r] = run([
    { source: 'json', path: 'data.status', op: 'eq', value: 'DONE' },
    { source: 'json', path: 'data.price', op: 'gt', value: '100' },
    { source: 'json', path: 'data.price', op: 'eq', value: '120' },
    { source: 'json', path: 'data.tags', op: 'contains', value: 'b' },
    { source: 'json', path: 'data.items[-1].stock', op: 'gte', value: '3' },
    { source: 'json', path: 'data.missing', op: 'missing' },
    { source: 'text', op: 'matches', value: '/"done"/i' },
    { source: 'header', path: 'X-Left', op: 'lt', value: '10' },
    { source: 'status', op: 'eq', value: '200' },
    { source: 'js', expr: 'json.data.items.some(i => i.stock > 0) && status === 200' },
  ], [res]);
  assert.deepEqual(r.results.map((x) => [x.label, x.pass]).filter(([, p]) => !p), []);
  assert.equal(r.matched, true);
  assert.equal(r.results[1].value, '120');
});

test('conditions: all vs any, errors are reported not thrown, nothing = never matched', () => {
  const conds = [{ source: 'json', path: 'data.status', op: 'eq', value: 'PENDING' }, { source: 'status', op: 'eq', value: '200' }];
  assert.equal(run(conds, [res], 'all')[0].matched, false);
  assert.equal(run(conds, [res], 'any')[0].matched, true);
  const [e] = run([{ source: 'js', expr: 'json.nope.deeper' }], [res]);
  assert.equal(e.matched, false);
  assert.match(e.results[0].error, /undefined/);
  assert.equal(run([], [res])[0].matched, false);
});

test('"changed" fires only when the value differs from the previous response', () => {
  const at = (p) => responseOf(JSON.stringify({ p }));
  const out = run([{ source: 'json', path: 'p', op: 'changed' }], [at(1), at(1), at(2), at(2)]);
  assert.deepEqual(out.map((x) => x.matched), [false, false, true, false]);
  const js = run([{ source: 'js', expr: 'prev !== undefined && json.p > prev.p' }], [at(1), at(3), at(2)]);
  assert.deepEqual(js.map((x) => x.matched), [false, true, false]);
});

test('invalid conditions are named by number', () => {
  assert.throws(() => compileConditions([{ source: 'json', path: 'a', op: 'eq', value: 1 }, { source: 'json', path: 'a[', op: 'eq' }]), /Điều kiện 2/);
  assert.throws(() => compileConditions([{ source: 'json', path: 'a', op: 'matches', value: '/(/' }]), /regex/);
  assert.throws(() => compileConditions([{ source: 'js', expr: 'a +' }]), /Điều kiện 1/);
  assert.throws(() => compileConditions([{ source: 'json', path: 'a', op: 'gt', value: ' ' }]), /giá trị/);
});

test('names are ASCII', () => {
  assert.equal(safeName('Đơn hàng #42 '), 'Don-hang-42');
  assert.equal(safeName('  '), 'api');
});

const REQ = parseCurl(`curl 'https://shop.vn/api/order' -H 'authorization: Bearer t' -H 'cookie: a=1' -H 'sec-ch-ua: x' -H 'user-agent: y'`);

test('snippet: valid JS, forbidden headers dropped, warnings, interval floor', () => {
  const { code, warnings, origin } = buildSnippet({ request: REQ, name: 'đơn', every: 0.05, conditions: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }], actions: { webhook: { kind: 'ntfy', url: 'https://ntfy.sh/k' } } });
  assert.doesNotThrow(() => new Function(code));
  assert.equal(origin, 'https://shop.vn');
  assert.match(code, /"authorization": "Bearer t"/);
  assert.doesNotMatch(code, /cookie|sec-ch-ua|user-agent/i);
  assert.match(code, /let EVERY = 100;/);
  assert.match(code, /ntfy\.sh\/k/);
  assert.match(code, /poll\["don"\]\.stop\(\)/);
  assert.ok(warnings.some((w) => /Cookie/.test(w)) && warnings.some((w) => /tối thiểu/.test(w)) && warnings.some((w) => /Authorization/.test(w)));
});

/** Runs a snippet in a fake page; fetch answers from `answers` one by one. */
async function runSnippet(opts, answers) {
  const calls = [];
  const logs = [];
  const page = {
    document: { title: 'T', hasFocus: () => true },
    addEventListener() {}, removeEventListener() {},
    fetch: async (url, init) => {
      calls.push({ url, init });
      const a = answers[Math.min(calls.length - 1, answers.length - 1)];
      return { status: a.status ?? 200, ok: true, text: async () => JSON.stringify(a.body), headers: new Map(Object.entries(a.headers || {})) };
    },
    console: { log: (...a) => logs.push(a.join(' ')) },
  };
  page.window = page;
  page.window.Headers = Map;
  const { code } = buildSnippet(opts);
  new Function('window', 'document', 'addEventListener', 'removeEventListener', 'fetch', 'console', code)(page, page.document, page.addEventListener, page.removeEventListener, page.fetch, page.console);
  for (let i = 0; i < 50 && !logs.some((l) => /Đã dừng/.test(l)); i++) await new Promise((ok) => setTimeout(ok, 5));
  return { calls, logs, state: page.poll[safeName(opts.name)] };
}

test('snippet runs: calls the API with the request, stops and notifies on match', async () => {
  const { calls, logs, state } = await runSnippet({
    request: { method: 'POST', url: 'https://a.b/x', headers: [['x-k', 'v']], body: '{"id":1}' }, name: 't1', every: 60,
    conditions: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
  }, [{ body: { status: 'DONE' } }]);
  assert.equal(calls.length, 1);
  assert.deepEqual({ ...calls[0].init, body: JSON.parse(calls[0].init.body) },
    { method: 'POST', headers: { 'x-k': 'v' }, body: { id: 1 }, credentials: 'include', cache: 'no-store' });
  assert.ok(logs.some((l) => /đạt điều kiện/.test(l)));
  assert.ok(logs.some((l) => /Đã dừng \(đạt điều kiện\) sau 1 lần/.test(l)));
  assert.equal(state.last.json.status, 'DONE');
});

test('snippet runs: stops after MAX_RUNS without a match', async () => {
  const { calls, logs } = await runSnippet({
    request: { method: 'GET', url: '/api/x', headers: [], body: null }, name: 't2', every: 60, maxRuns: 1,
    conditions: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
  }, [{ body: { status: 'WAIT' } }]);
  assert.equal(calls.length, 1);
  assert.ok(logs.some((l) => /chưa đạt/.test(l)));
  assert.ok(logs.some((l) => /đủ 1 lần/.test(l)));
  assert.ok(!logs.some((l) => /đạt điều kiện/.test(l)));
});

// ---------- elements, actions, output options ----------

/** Tiny DOM: elements by selector, each { text, attrs, value }. */
function fakeDoc(map) {
  const el = (d) => d && {
    innerText: d.text, textContent: d.text, innerHTML: '<b>' + d.text + '</b>', getAttribute: (k) => d.attrs?.[k] ?? null,
    ...(d.value !== undefined ? { value: d.value } : {}), click() { d.clicked = (d.clicked || 0) + 1; }, scrollIntoView() {},
  };
  const all = (s) => (Array.isArray(map[s]) ? map[s] : map[s] ? [map[s]] : []);
  return { querySelector: (s) => el(all(s)[0]), querySelectorAll: (s) => all(s).map(el) };
}

test('element conditions: text, number in text (VN / US formats), count, exists, attr, value', () => {
  const doc = fakeDoc({
    '#price': { text: '  1.299.000 ₫ ' }, '#usd': { text: '$1,299.50' }, '#dec': { text: 'Còn 12,5 kg' },
    '.item': [{ text: 'a' }, { text: 'b' }, { text: 'c' }], 'a.buy': { text: 'Mua', attrs: { href: '/cart' } }, '#q': { text: '', value: '7' },
  });
  const r = { doc, text: '', json: undefined, headers: {} };
  const [x] = evaluate(compileConditions([
    { source: 'el', path: '#price', pick: 'number', op: 'lt', value: '1300000' },
    { source: 'el', path: '#usd', pick: 'number', op: 'eq', value: '1299.5' },
    { source: 'el', path: '#dec', pick: 'number', op: 'eq', value: '12.5' },
    { source: 'el', path: '.item', pick: 'count', op: 'gte', value: '3' },
    { source: 'el', path: '.sold-out', pick: 'exists', op: 'falsy' },
    { source: 'el', path: 'a.buy', pick: 'attr', attr: 'href', op: 'eq', value: '/cart' },
    { source: 'el', path: '#price', op: 'contains', value: '299' },
    { source: 'el', path: '#q', pick: 'value', op: 'eq', value: '7' },
    { source: 'js', expr: '$$(".item").map(e => e.textContent).join("") === "abc" && $("#q").value == 7' },
  ], [{ label: 'Giá', source: 'el', path: '#price', pick: 'number' }], 'page'), [r]);
  assert.deepEqual(x.results.filter((y) => !y.pass).map((y) => [y.label, y.value, y.error]), []);
  assert.deepEqual(x.values, { 'Giá': 1299000 });
});

test('page mode refuses API-only sources; records get unique labels', () => {
  assert.throws(() => compileConditions([{ source: 'json', path: 'a', op: 'exists' }], [], 'page'), /chỉ dùng khi gọi API/);
  assert.throws(() => compileConditions([{ source: 'el', path: '', op: 'exists' }]), /selector/);
  const c = compileConditions([], [{ source: 'json', path: 'a' }, { source: 'json', path: 'a' }, { label: 'X', source: 'status' }]);
  assert.deepEqual(c.records.map((x) => x.label), ['a', 'a (2)', 'X']);
});

test('the script holds only the helpers and features that are used', () => {
  const base = { request: { method: 'GET', url: 'https://a.b/x', headers: [], body: null }, conditions: [{ source: 'status', op: 'truthy' }] };
  const lean = buildSnippet({ ...base, background: false, actions: {} }).code;
  for (const s of ['const get', 'const same', 'const pick', 'Worker', 'AudioContext', 'Notification', 'download', 'saveLog', 'DOMParser', 'JITTER', 'TIMEOUT', 'fill(']) assert.ok(!lean.includes(s), s);
  const full = buildSnippet({ ...base, request: { ...base.request, url: 'https://a.b/x?n={{n}}' }, jitter: 20, timeout: 5,
    conditions: [{ source: 'el', path: '.x', op: 'exists' }, { source: 'json', path: 'a', op: 'contains', value: 'b' }],
    actions: { sound: true, desktop: true, title: true, keepLog: true, save: 'response' } }).code;
  for (const s of ['const get', 'const same', 'const has', 'const pick', 'const toNum', 'Worker', 'AudioContext', 'Notification', 'download', 'saveLog', 'DOMParser', 'JITTER', 'AbortSignal.timeout', 'fill(']) assert.ok(full.includes(s), s);
  assert.doesNotThrow(() => new Function(full));
  const min = buildSnippet({ ...base, minify: true, actions: { sound: true } }).code;
  assert.ok(!/^\s*\/\//m.test(min) && !/\n\s*\n/.test(min.trim()));
  assert.doesNotThrow(() => new Function(min));
});

test('userscript output: header with @match from the request, needs one in page mode', () => {
  const { code } = buildSnippet({ request: { method: 'GET', url: 'https://shop.vn/api/x', headers: [], body: null }, output: 'userscript' });
  assert.match(code, /^\/\/ ==UserScript==[\s\S]*\/\/ @match {8}https:\/\/shop\.vn\/\*[\s\S]*==\/UserScript==/);
  assert.doesNotThrow(() => new Function(code));
  assert.throws(() => buildSnippet({ target: 'page', output: 'userscript' }), /@match/);
  assert.match(buildSnippet({ target: 'page', output: 'userscript', match: 'https://x.vn/p/*', minify: true }).code, /@match {8}https:\/\/x\.vn\/p\/\*/);
});

test('custom code is checked for syntax errors', () => {
  assert.throws(() => buildSnippet({ target: 'page', actions: { onMatch: 'if (' } }), /Code "khi đạt"/);
  assert.doesNotThrow(() => buildSnippet({ target: 'page', actions: { onEach: 'await sleep(1); log(values)' } }));
});

/** Runs a script with the given globals; resolves once it says it stopped. */
async function runWith(code, globals) {
  const logs = [];
  const g = { console: { log: (...a) => logs.push(a.map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')) }, addEventListener() {}, removeEventListener() {},
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 3)), clearTimeout, ...globals }; // short timers: the script's 60 s cleanup would keep the test alive
  g.window = g;
  new Function(...Object.keys(g), code)(...Object.values(g));
  for (let i = 0; i < 100 && !logs.some((l) => /Đã dừng/.test(l)); i++) await new Promise((ok) => setTimeout(ok, 5));
  return { logs, g };
}

function fakePage(map, bodyText = '') {
  const downloads = [];
  return {
    downloads,
    document: {
      ...fakeDoc(map), title: 'T', hasFocus: () => true, body: { innerText: bodyText },
      documentElement: { outerHTML: '<html></html>', appendChild() {} },
      createElement: () => ({ style: {}, click() { downloads.push(this.download); }, remove() {} }),
    },
    location: { href: 'https://shop.vn/p/1' },
  };
}

test('page mode runs: reads elements, records, clicks, saves values and log, runs the hook', async () => {
  const { downloads, ...page } = fakePage({ '#stock': { text: 'Còn 3 sản phẩm' }, '#price': { text: '990.000đ' }, 'button.buy': { text: 'Mua' } }, 'Còn hàng');
  const { code } = buildSnippet({
    target: 'page', name: 'shop', every: 60, background: false,
    conditions: [{ source: 'el', path: '#stock', pick: 'number', op: 'gt', value: '0' }, { source: 'text', op: 'contains', value: 'Còn hàng' }],
    records: [{ label: 'Giá', source: 'el', path: '#price', pick: 'number' }],
    actions: { click: 'button.buy', save: 'values', keepLog: true, logFormat: 'csv', autoSave: true, onMatch: "log('HOOK', values['Giá'], $('#stock').textContent)" },
  });
  const { logs, g } = await runWith(code, page);
  assert.ok(logs.some((l) => /Đã bấm button\.buy/.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /HOOK 990000 Còn 3 sản phẩm/.test(l)));
  assert.ok(logs.some((l) => /Đã dừng \(đạt điều kiện\) sau 1 lần/.test(l)));
  assert.equal(downloads.length, 2);
  assert.match(downloads[0], /^shop-[\dT-]+\.json$/);
  assert.match(downloads[1], /^shop-log-[\dT-]+\.csv$/);
  assert.equal(g.poll.shop.history.length, 1);
  assert.equal(g.poll.shop.history[0]['Giá'], 990000);
});

test('api mode fills {{n}} placeholders and reads elements of an HTML response', async () => {
  const calls = [];
  const { code } = buildSnippet({
    request: { method: 'POST', url: 'https://a.b/p?n={{n}}', headers: [], body: '{"run":"{{n}}"}' }, name: 'h', every: 60, maxRuns: 1, background: false,
    conditions: [{ source: 'el', path: '#s', op: 'eq', value: 'Còn hàng' }],
  });
  const { logs } = await runWith(code, {
    fetch: async (url, init) => { calls.push({ url, body: init.body }); return { status: 200, ok: true, text: async () => '<div id="s">Hết hàng</div>', headers: new Map() }; },
    DOMParser: class { parseFromString(t) { return fakeDoc({ '#s': { text: t.match(/>([^<]*)</)[1] } }); } },
  });
  assert.deepEqual(calls, [{ url: 'https://a.b/p?n=1', body: '{"run":"1"}' }]);
  assert.ok(logs.some((l) => /chưa đạt.*Hết hàng/.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /đủ 1 lần/.test(l)));
});
