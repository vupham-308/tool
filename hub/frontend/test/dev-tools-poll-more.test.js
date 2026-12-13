// Dev tool "Gọi API lặp", second part: arrays, relative ops, streak, steps + vars, guards, persistence,
// schedule, message template, configs / presets / share links, picker output, ZIP writer, Node.js output:  npm test
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';
import { CONFIG_DEFAULTS, decodeShare, encodeShare, normalizeConfig, optsFromConfig, PRESETS, presetConfig } from '../src/dev-tools/pollConfig.js';
import { buildSnippet, compileConditions, evaluate, parsePicks, pickerScript, responseOf } from '../src/dev-tools/pollSnippet.js';
import { zipBlock } from '../src/dev-tools/pollRuntime.js';

const json = (o, status = 200) => responseOf(JSON.stringify(o), status);

function fakeDoc(map) {
  const el = (d) => d && {
    innerText: d.text, textContent: d.text, getAttribute: (k) => d.attrs?.[k] ?? null, click() { d.clicked = (d.clicked || 0) + 1; }, scrollIntoView() {},
  };
  const all = (s) => (Array.isArray(map[s]) ? map[s] : map[s] ? [map[s]] : []);
  return { querySelector: (s) => el(all(s)[0]), querySelectorAll: (s) => all(s).map(el) };
}

test('arrays: items[*] with any / all / none / at least N; elements with a quantifier', () => {
  const r = json({ items: [{ stock: 0 }, { stock: 3 }, { stock: 5 }], tags: { a: 'x', b: 'y' } });
  const [x] = evaluate(compileConditions([
    { source: 'json', path: 'items[*].stock', op: 'gt', value: '0' },
    { source: 'json', path: 'items[*].stock', quant: 'all', op: 'gte', value: '0' },
    { source: 'json', path: 'items[*].stock', quant: 'none', op: 'gt', value: '9' },
    { source: 'json', path: 'items[*].stock', quant: 'atLeast', quantN: 2, op: 'gt', value: '0' },
    { source: 'json', path: 'tags.*', op: 'eq', value: 'y' },
  ]), [r]);
  assert.deepEqual(x.results.map((y) => y.pass), [true, true, true, true, true]);
  assert.deepEqual(x.results[0].value, [0, 3, 5]);
  const [y] = evaluate(compileConditions([{ source: 'json', path: 'items[*].stock', quant: 'atLeast', quantN: 3, op: 'gt', value: '0' }]), [r]);
  assert.equal(y.matched, false);
  const doc = fakeDoc({ '.p': [{ text: '10.000đ' }, { text: '25.000đ' }] });
  const [z] = evaluate(compileConditions([
    { source: 'el', path: '.p', pick: 'number', quant: 'all', op: 'lt', value: '30000' },
    { source: 'el', path: '.p', pick: 'number', quant: 'any', op: 'eq', value: '25000' },
    { source: 'el', path: '.p', pick: 'number', op: 'eq', value: '10000' },
  ], [], 'page'), [{ doc, text: '', headers: {} }]);
  assert.deepEqual(z.results.map((v) => v.pass), [true, true, true]);
  assert.throws(() => compileConditions([{ source: 'json', path: 'a[*]', op: 'dec' }]), /một giá trị/);
});

test('relative ops: up / down vs previous, % vs first; streak needs N in a row', () => {
  const run = (cond, values, streak = 1) => evaluate(compileConditions([cond]), values.map((p) => json({ p })), 'all', streak).map((x) => x.matched);
  assert.deepEqual(run({ source: 'json', path: 'p', op: 'dec' }, [10, 9, 9, 12]), [false, true, false, false]);
  assert.deepEqual(run({ source: 'json', path: 'p', op: 'inc' }, [10, 9, 9, 12]), [false, false, false, true]);
  assert.deepEqual(run({ source: 'json', path: 'p', op: 'decPct', value: '10' }, [100, 95, 91, 90, 80]), [false, false, false, true, true]);
  assert.deepEqual(run({ source: 'json', path: 'p', op: 'incPct', value: '50%' }, ['1.000.000 ₫', '1.400.000 ₫', '1.500.000 ₫']), [false, false, true]);
  assert.deepEqual(run({ source: 'json', path: 'p', op: 'gt', value: '0' }, [1, 1, 0, 1, 1, 1], 2), [false, true, false, false, true, true]);
  assert.throws(() => compileConditions([{ source: 'json', path: 'p', op: 'decPct', value: 'x' }]), /phần trăm/);
});

test('config: defaults fill gaps, unknown keys dropped, share link has no secrets and round-trips', () => {
  const c = normalizeConfig({ every: 30, nope: 1, conds: [{ source: 'el', path: '#a', op: 'exists', id: 9, junk: 2 }], steps: [{ name: 'login', reqText: 'curl https://a.b -H "authorization: x"', extracts: [{ name: 't', source: 'json', path: 't' }] }] });
  assert.equal(c.every, 30);
  assert.equal(c.nope, undefined);
  assert.deepEqual(c.conds, [{ source: 'el', path: '#a', op: 'exists' }]);
  const back = decodeShare(encodeShare(c));
  assert.equal(back.every, 30);
  assert.equal(back.steps[0].reqText, '');
  assert.equal(back.steps[0].name, 'login');
  assert.ok(encodeShare(CONFIG_DEFAULTS).length < 40);
  assert.throws(() => decodeShare('###'), /hỏng/);
  assert.throws(() => optsFromConfig({ ...c, steps: [{ ...c.steps[0], reqText: 'oops' }] }, 'https://a.b/x', ''), /Bước 1/);
});

test('every preset builds a valid script', () => {
  for (const p of PRESETS) {
    const c = presetConfig(p.id);
    const { code } = buildSnippet(optsFromConfig(c, 'https://shop.vn/api/x', 'https://ntfy.sh/x'));
    assert.doesNotThrow(() => new Function(code), p.id);
  }
});

test('picker script is valid JS and its output is checked', () => {
  assert.doesNotThrow(() => new Function(pickerScript()));
  const { items } = parsePicks(JSON.stringify({ hdnPick: 1, url: 'https://a.b', items: [{ selector: '#x', role: 'cond' }, { selector: ' ' }] }));
  assert.deepEqual(items.map((i) => i.selector), ['#x']);
  assert.throws(() => parsePicks('{"a":1}'), /script chọn/);
});

test('ZIP writer: valid local headers, CRC-32, central directory', async () => {
  const zip = new Function(zipBlock + '\n  return zip;')();
  const files = [{ name: 'ảnh-1.txt', blob: new Blob(['hello']) }, { name: 'b.bin', blob: new Blob([new Uint8Array([0, 1, 2, 255])]) }];
  const buf = new Uint8Array(await (await zip(files)).arrayBuffer());
  const dv = new DataView(buf.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  assert.equal(dv.getUint32(14, true), crc32(Buffer.from('hello')));
  assert.equal(new TextDecoder().decode(buf.slice(30, 30 + dv.getUint16(26, true))), 'ảnh-1.txt');
  const end = buf.length - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  assert.equal(dv.getUint16(end + 10, true), 2);
  const cd = dv.getUint32(end + 16, true);
  assert.equal(dv.getUint32(cd, true), 0x02014b50);
  assert.equal(dv.getUint32(cd + 16, true), crc32(Buffer.from('hello')));
});

/** Runs a script with fake globals; timers are shortened so waits take milliseconds. Resolves when it stops. */
async function runWith(code, globals = {}, until = /Đã dừng/) {
  const logs = [];
  const g = {
    console: { log: (...a) => logs.push(a.filter((x) => typeof x !== 'string' || !x.startsWith('color:')).map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ')) },
    addEventListener() {}, removeEventListener() {},
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms, 3)), clearTimeout,
    ...globals,
  };
  g.window = g;
  new Function(...Object.keys(g), code)(...Object.values(g));
  for (let i = 0; i < 400 && !logs.some((l) => until.test(l)); i++) await new Promise((ok) => setTimeout(ok, 5));
  return { logs, g };
}
const reply = (body, status = 200, extra = {}) => ({ status, ok: status < 300, url: extra.url || 'https://a.b/x', redirected: !!extra.redirected, text: async () => JSON.stringify(body), headers: new Map(Object.entries(extra.headers || {})) });
const API = (url = 'https://a.b/x') => ({ method: 'GET', url, headers: [], body: null });

test('steps: variables flow into the main request; 401 re-runs the steps once', async () => {
  const calls = [];
  let token = 0;
  const { code } = buildSnippet({
    request: { method: 'GET', url: 'https://a.b/x?u={{uid}}', headers: [['authorization', 'Bearer {{token}}']], body: null }, name: 's', background: false, every: 2,
    steps: [{ name: 'login', request: { method: 'POST', url: 'https://a.b/login', headers: [], body: '{"u":1}' }, extracts: [{ name: 'token', source: 'json', path: 'token' }, { name: 'uid', source: 'header', path: 'x-uid' }] }],
    conditions: [{ source: 'json', path: 'status', op: 'eq', value: 'DONE' }],
  });
  const { logs } = await runWith(code, {
    fetch: async (url, init) => {
      calls.push(url + ' ' + (init.headers.authorization || ''));
      if (url.endsWith('/login')) return reply({ token: 't' + ++token }, 200, { headers: { 'x-uid': '7' } });
      return init.headers.authorization === 'Bearer t1' ? reply({}, 401) : reply({ status: 'DONE' });
    },
  });
  assert.deepEqual(calls, ['https://a.b/login ', 'https://a.b/x?u=7 Bearer t1', 'https://a.b/login ', 'https://a.b/x?u=7 Bearer t2']);
  assert.ok(logs.some((l) => /đạt điều kiện/.test(l)), logs.join('\n'));
});

test('guards: expired session stops with an alert; repeated errors and missing elements alert once', async () => {
  const auth = await runWith(buildSnippet({ request: API(), name: 'a', background: false, conditions: [{ source: 'status', op: 'eq', value: '200' }] }).code,
    { fetch: async () => reply({}, 200, { redirected: true, url: 'https://a.b/dang-nhap?next=/x' }) });
  assert.ok(auth.logs.some((l) => /⚠ a: có vẻ đã hết phiên đăng nhập/.test(l)), auth.logs.join('\n'));
  assert.ok(auth.logs.some((l) => /Đã dừng \(hết phiên đăng nhập\)/.test(l)));

  const errs = await runWith(buildSnippet({ request: API(), name: 'e', background: false, maxRuns: 4, guard: { errors: 2 }, conditions: [{ source: 'status', op: 'eq', value: '200' }] }).code,
    { fetch: async () => { throw new Error('down'); } });
  assert.equal(errs.logs.filter((l) => /⚠ e: \d lần liền gặp lỗi/.test(l)).length, 1, errs.logs.join('\n'));

  const doc = fakeDoc({});
  const miss = await runWith(buildSnippet({ target: 'page', name: 'm', background: false, maxRuns: 3, guard: { missing: 2 }, conditions: [{ source: 'el', path: '#gone', op: 'exists' }] }).code,
    { document: { ...doc, body: { innerText: '' }, title: '' }, location: { href: 'https://a.b/' } });
  assert.equal(miss.logs.filter((l) => /không thấy element: #gone/.test(l)).length, 1, miss.logs.join('\n'));
});

test('persistence: a reload does not alert again for the same match', async () => {
  const store = {};
  const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
  const opts = { request: API(), name: 'p', background: false, persist: true, maxRuns: 1, onMatch: 'continue', conditions: [{ source: 'json', path: 'ok', op: 'truthy' }] };
  const fetch = async () => reply({ ok: true });
  const first = await runWith(buildSnippet(opts).code, { fetch, localStorage });
  assert.ok(first.logs.some((l) => /✅ p: đạt điều kiện/.test(l)));
  const second = await runWith(buildSnippet(opts).code, { fetch, localStorage });
  assert.ok(second.logs.some((l) => /Tiếp tục từ trạng thái đã lưu \(1 lần trước, đang đạt\)/.test(l)), second.logs.join('\n'));
  assert.ok(!second.logs.some((l) => /✅ p: đạt điều kiện/.test(l)));
  assert.equal(JSON.parse(store['hdn-poll:p']).runs, 2);
});

test('cooldown, message template, records in the message', async () => {
  let n = 0;
  const { logs } = await runWith(buildSnippet({
    request: API(), name: 'c', background: false, maxRuns: 3, onMatch: 'continue', cooldown: 600,
    conditions: [{ source: 'json', path: 'p', op: 'lt', value: '100' }], records: [{ label: 'Giá', source: 'json', path: 'p' }],
    actions: { message: 'Giá còn {Giá} ({name}, lần {n})' },
  }).code, { fetch: async () => reply({ p: [50, 150, 60][n++] }) });
  assert.ok(logs.some((l) => /Giá còn 50 \(c, lần 1\)/.test(l)), logs.join('\n'));
  assert.ok(logs.some((l) => /chưa hết thời gian giãn cách/.test(l)));
});

test('schedule: outside the hours window nothing is called until runNow()', async () => {
  const d = new Date(), hm = (m) => String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const now = d.getHours() * 60 + d.getMinutes();
  let calls = 0;
  const { g, logs } = await runWith(buildSnippet({ request: API(), name: 'h', background: false, hours: { from: hm(now + 120), to: hm(now + 180) }, conditions: [{ source: 'status', op: 'eq', value: '200' }] }).code,
    { fetch: async () => { calls++; return reply({}); } }, /Ngoài khung giờ/);
  assert.equal(calls, 0, logs.join('\n'));
  g.poll.h.runNow();
  for (let i = 0; i < 50 && !calls; i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.equal(calls, 1);
  g.poll.h.stop();
});

test('pause / resume / setEvery from the console', async () => {
  let calls = 0;
  const { g } = await runWith(buildSnippet({ request: API(), name: 'ctl', background: false, conditions: [{ source: 'status', op: 'eq', value: '500' }] }).code,
    { fetch: async () => { calls++; return reply({}); } }, /#2 /);
  g.poll.ctl.pause();
  await new Promise((ok) => setTimeout(ok, 30));
  const paused = calls;
  await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(calls, paused);
  g.poll.ctl.resume();
  for (let i = 0; i < 50 && calls === paused; i++) await new Promise((ok) => setTimeout(ok, 5));
  assert.ok(calls > paused);
  g.poll.ctl.stop();
});

test('Node.js output runs for real against a local server: files, log, state', async () => {
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ count: hits, cookie: req.headers.cookie || '' }));
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/api`;
  const dir = mkdtempSync(join(tmpdir(), 'poll-node-'));
  const { code, file } = buildSnippet({
    output: 'node', request: { method: 'GET', url, headers: [['Cookie', 'sid=1'], ['Host', 'x']], body: null }, name: 'nd', every: 2, maxRuns: 5, persist: true,
    conditions: [{ source: 'json', path: 'count', op: 'gte', value: '2' }, { source: 'json', path: 'cookie', op: 'eq', value: 'sid=1' }],
    records: [{ label: 'Lần', source: 'json', path: 'count' }],
    actions: { save: 'values', keepLog: true, autoSave: true, logFormat: 'csv', message: 'xong {Lần}' },
  });
  writeFileSync(join(dir, file), code);
  const out = await new Promise((ok, fail) => execFile(process.execPath, [file], { cwd: dir, timeout: 20000 }, (e, stdout, stderr) => (e ? fail(new Error(stderr || e.message)) : ok(stdout))));
  server.close();
  assert.match(out, /xong 2/);
  assert.match(out, /Đã dừng \(đạt điều kiện\) sau 2 lần/);
  const files = readdirSync(join(dir, 'poll-nd'));
  assert.ok(files.includes('state.json'));
  assert.ok(files.some((f) => /^nd-log-.*\.csv$/.test(f)), files.join(','));
  const saved = files.find((f) => /^nd-\d.*\.json$/.test(f));
  assert.ok(saved, files.join(','));
  assert.equal(JSON.parse(readFileSync(join(dir, 'poll-nd', saved), 'utf8')).values['Lần'], 2);
  const csv = readFileSync(join(dir, 'poll-nd', files.find((f) => f.endsWith('.csv'))), 'utf8');
  assert.equal(csv.trim().split('\r\n').length, 3);
  assert.throws(() => buildSnippet({ output: 'node', target: 'page' }), /Node/);
  assert.throws(() => buildSnippet({ output: 'node', request: API(), conditions: [{ source: 'el', path: '#a', op: 'exists' }] }), /trình duyệt/);
});

// ---------- fields from a sample response, payload override, empty steps ----------
import { activeSteps, mainRequest } from '../src/dev-tools/pollConfig.js';
import { fieldLines, listFields, parseRequest, suggestCondition, suggestRecord } from '../src/dev-tools/pollSnippet.js';

test('fields of a sample response: nested paths, arrays merged under [*], odd keys quoted', () => {
  const sample = { code: 0, data: { shipments: [{ id: 1, fee: 15000, ok: true }, { id: 2, fee: 22000, ok: false, note: null }], 'tổng tiền': 37000 }, tags: ['a', 'b'] };
  const f = Object.fromEntries(listFields(sample).map((x) => [x.path, x]));
  assert.deepEqual(Object.keys(f), ['code', 'data.shipments', 'data.shipments[*].id', 'data.shipments[*].fee', 'data.shipments[*].ok', 'data.shipments[*].note', 'data["tổng tiền"]', 'tags', 'tags[*]']);
  assert.equal(f['data.shipments'].length, 2);
  assert.deepEqual(f['data.shipments[*].fee'].samples, [15000, 22000]);
  assert.equal(f['data.shipments[*].fee'].many, true);
  assert.equal(f['data.shipments[*].ok'].type, 'boolean');
  // every suggestion compiles and passes on the sample it came from
  const r = json(sample);
  for (const x of Object.values(f)) {
    const c = suggestCondition(x);
    const [res] = evaluate(compileConditions([c], [suggestRecord(x)]), [r]);
    assert.equal(res.results[0].error, '', x.path);
    // a field that is always null gets "exists": it alerts once it gets a value, so it fails on the sample
    if (!['changed', 'lt', 'gt'].includes(c.op) && x.type !== 'null') assert.equal(res.results[0].pass, true, x.path + ' ' + JSON.stringify(c));
  }
  assert.deepEqual(suggestCondition(f['data.shipments']), { source: 'json', path: 'data.shipments.length', op: 'gt', value: '2' });
  assert.equal(suggestRecord(f['data["tổng tiền"]']).label, 'tổng tiền');
});

test('payload / method typed in the form override a pasted URL; empty steps are skipped', () => {
  const r = mainRequest('https://shop.vn/api/x', { body: '{"cartId":1}' });
  assert.equal(r.method, 'POST');
  assert.deepEqual(r.headers, [['Content-Type', 'application/json']]);
  assert.equal(mainRequest('https://shop.vn/api/x', { method: 'put', body: 'a=1' }).method, 'PUT');
  assert.equal(mainRequest(`curl https://a.b -d 'x=1'`, { body: '' }).body, null);
  const c = normalizeConfig({ steps: [{ name: 'trống', reqText: '' }, { name: 'ok', reqText: 'https://a.b/t', extracts: [{ name: 't', source: 'json', path: 't' }] }] });
  assert.deepEqual(activeSteps(c).map((s) => s.name), ['ok']);
  const opts = optsFromConfig(c, 'https://a.b/x', '', { method: 'POST', body: '{}' });
  assert.equal(opts.steps.length, 1);
  assert.equal(opts.request.method, 'POST');
  assert.doesNotThrow(() => buildSnippet(opts));
});

test('start time: clock-only or full date-time, countdown pacing in the script', () => {
  const base = { target: 'api', request: parseRequest('https://a.b/x'), conditions: [{ source: 'json', path: 'ok', op: 'truthy' }], actions: {} };
  const clock = buildSnippet({ ...base, startAt: '08:30:15', countdown: { far: 45, near: 5 } }).code;
  assert.match(clock, /const START_AT = "08:30:15";/);
  assert.match(clock, /const COUNTDOWN = \[45000, 5000\];/);
  assert.match(clock, /d\.setDate\(d\.getDate\(\) \+ 1\)/);
  const full = buildSnippet({ ...base, startAt: '2027-01-02T08:30:15' }).code;
  assert.match(full, /const COUNTDOWN = \[30000, 10000\];/);
  assert.doesNotMatch(full, /setDate/);
  assert.doesNotMatch(buildSnippet(base).code, /COUNTDOWN/);
  assert.throws(() => buildSnippet({ ...base, startAt: 'mai 8h' }), /không hợp lệ/);
  // the waits the script makes: lines every 30 s, landing on the 1-minute mark, then every 10 s
  const step = (left, [far, near] = [30000, 10000]) => (left > 60000 ? Math.min(far, left - 60000) || far : Math.min(near, left));
  const lines = [];
  for (let left = 150000; left > 0; left -= step(left)) lines.push(left / 1000);
  assert.deepEqual(lines, [150, 120, 90, 60, 50, 40, 30, 20, 10]);
  const odd = [];
  for (let left = 75500; left > 0; left -= step(left)) odd.push(left / 1000);
  assert.deepEqual(odd, [75.5, 60, 50, 40, 30, 20, 10]);
});

test('interval in ms / s / min: exact EVERY, readable log, warning under 1 s', () => {
  const base = { target: 'api', request: parseRequest('https://a.b/x'), conditions: [{ source: 'json', path: 'ok', op: 'truthy' }], actions: {} };
  const fast = buildSnippet({ ...base, every: 0.25 });
  assert.match(fast.code, /let EVERY = 250;/);
  assert.ok(fast.warnings.some((w) => /dưới 1 giây/.test(w)));
  assert.match(buildSnippet({ ...base, every: 300 }).code, /let EVERY = 300000;/);
  assert.ok(!buildSnippet({ ...base, every: 2 }).warnings.some((w) => /dưới 1 giây|tối thiểu/.test(w)));
  assert.ok(!buildSnippet({ ...base, target: 'page', conditions: [{ source: 'el', path: '#p', op: 'exists' }], every: 0.5 }).warnings.some((w) => /dưới 1 giây/.test(w)));
  const dur = new Function(/const dur = [^\n]+/.exec(fast.code)[0] + '; return dur;')();
  assert.deepEqual([250, 1500, 10000, 120000].map(dur), ['250 ms', '1.5 giây', '10 giây', '2 phút']);
  assert.equal(optsFromConfig(normalizeConfig({ every: 0.5, everyUnit: 'ms' }), 'https://a.b/x', '').every, 0.5);
});

test('field lines: every listed field has the line it is written on (list beside the JSON)', () => {
  const sample = { status: { error_code: 0 }, data: { list: [{ name: 'a', tags: ['x', 'y'] }, { name: 'b', tags: [] }], 'tổng tiền': 1 } };
  const text = JSON.stringify(sample, null, 2);
  const lines = fieldLines(text);
  const rows = text.split('\n');
  for (const f of listFields(sample)) {
    assert.ok(lines.has(f.path), f.path);
    const key = f.path.replace(/\[\*\]$/, '').split(/[.[\]"]+/).filter(Boolean).pop();
    if (!/\[\*\]$/.test(f.path)) assert.ok(rows[lines.get(f.path)].includes('"' + key + '"'), f.path + ' → ' + rows[lines.get(f.path)]);
  }
  assert.equal(lines.get('data.list[*].tags[*]'), rows.findIndex((r) => r.includes('"x"')));
  assert.doesNotThrow(() => fieldLines('{"a": [1, 2, {"b": "unterminated'));
});
