// Conditions and recorded values of the "Gọi API lặp" tab: what they read (JSON path, element, header…),
// how they compare, and the code the generated script uses for them. The same code is compiled here
// (new Function) to try conditions on a sample, so what you try is exactly what runs.

export const SOURCES = [
  { id: 'json', name: 'Trường JSON', api: true, node: true, hint: 'vd. data.status, items[0].price, items[*].stock' },
  { id: 'el', name: 'Element (CSS selector)', api: true, page: true, hint: 'vd. #price, .product .stock, button.buy' },
  { id: 'status', name: 'HTTP status', api: true, node: true },
  { id: 'header', name: 'Header phản hồi', api: true, node: true, hint: 'tên header, vd. x-ratelimit-remaining' },
  { id: 'text', name: 'Toàn bộ chữ', api: true, page: true, node: true },
  { id: 'js', name: 'Biểu thức JS', api: true, page: true, node: true, hint: 'json, text, doc, $(sel), $$(sel), status, headers, vars, prev, n — vd. $$(".item").length' },
];
const SRC = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

export const PICKS = [
  { id: 'text', name: 'chữ' },
  { id: 'number', name: 'số trong chữ' },
  { id: 'count', name: 'số lượng', single: true },
  { id: 'exists', name: 'có hay không', single: true },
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
  { id: 'changed', name: 'đổi so với lần trước', relative: true },
  { id: 'inc', name: 'tăng so với lần trước', relative: true },
  { id: 'dec', name: 'giảm so với lần trước', relative: true },
  { id: 'incPct', name: 'tăng ≥ x% so với lần đầu', value: true, relative: true, unit: '%' },
  { id: 'decPct', name: 'giảm ≥ x% so với lần đầu', value: true, relative: true, unit: '%' },
];
const OP = Object.fromEntries(OPS.map((o) => [o.id, o]));

/** How a condition over many values (items[*]…, or every element of a selector) passes. */
export const QUANTS = [
  { id: 'one', name: 'phần tử đầu', el: true },
  { id: 'any', name: 'có ít nhất 1' },
  { id: 'all', name: 'tất cả' },
  { id: 'none', name: 'không cái nào' },
  { id: 'atLeast', name: 'ít nhất N cái' },
];
const QUANT = Object.fromEntries(QUANTS.map((q) => [q.id, q]));

/**
 * "data.items[0]['a.b']" → ['data', 'items', 0, 'a.b']. A leading "$" or "$." is allowed.
 * "[*]" or ".*" is a wildcard (every item of an array / value of an object), stored as null.
 */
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
      const w = rest.match(/^\[\s*\*\s*\]/);
      if (n) { out.push(Number(n[1])); i += n[0].length; }
      else if (q) { out.push(q[2].replace(/\\(.)/g, '$1')); i += q[0].length; }
      else if (w) { out.push(null); i += w[0].length; }
      else throw new Error('Đường dẫn sai gần "' + rest.slice(0, 8) + '"');
      continue;
    }
    const m = s.slice(i).match(/^[^.[]+/);
    const key = m[0].trim();
    out.push(key === '*' ? null : key); i += m[0].length;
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
const isWild = (c) => c.source === 'json' && /\[\s*\*\s*\]|(^|\.)\*(\.|\[|$)/.test(c.path || '');

/** 'one' (a single value) or how many values must pass. */
export function quantOf(c) {
  if (c.source === 'el') return PICK[c.pick]?.single ? 'one' : QUANT[c.quant] ? c.quant : 'one';
  if (isWild(c)) return QUANT[c.quant] && c.quant !== 'one' ? c.quant : 'any';
  return 'one';
}
/** Whether the row can choose a quantifier (the UI shows the select). */
export const canQuant = (c) => (c.source === 'el' && !PICK[c.pick]?.single) || isWild(c);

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

/** Human label for one condition, also the key in the console log, the panel and saved files. */
export function conditionLabel(c) {
  const op = OP[opOf(c)];
  const q = quantOf(c);
  const quant = q === 'one' ? '' : ' (' + (q === 'atLeast' ? 'ít nhất ' + (Number(c.quantN) || 1) + ' cái' : QUANT[q].name) + ')';
  if (c.source === 'js' && op.id === 'truthy') return readLabel(c);
  return readLabel(c) + quant + ' ' + op.name + (op.value ? ' ' + shorten(String(c.value ?? '').trim(), 30) + (op.unit || '') : '');
}

const JS_VARS = ['json', 'text', 'status', 'headers', 'doc', 'n', 'vars'];
const usesName = (code, v) => new RegExp(`(^|[^\\w$.])${v.replace(/\$/g, '\\$')}(?![\\w$])`).test(code);

/** Throws unless the source can be read where the script runs. */
function checkEnv(c, where, env) {
  const s = SRC[c.source];
  if (!s) throw new Error(where + 'nguồn không rõ');
  if (env === 'page' && !s.page) throw new Error(where + `"${s.name}" chỉ dùng khi gọi API`);
  if (env === 'node' && !s.node) throw new Error(where + `"${s.name}" cần trình duyệt (Node không đọc được HTML)`);
  if (env === 'node' && c.source === 'js' && /(^|[^\w$.])(doc|\$|\$\$)(?![\w$])/.test(c.expr || '')) throw new Error(where + 'doc, $, $$ cần trình duyệt');
}

/** Source of `(r, p) => value` for a condition, a recorded value or a variable. r: this check, p: the previous one. */
export function readSource(c, where, env = 'api') {
  checkEnv(c, where, env);
  const p = (c.path || '').trim();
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
      const args = `${js(p)}, ${js(pick)}${pick === 'attr' ? ', ' + js(c.attr.trim()) : ''}`;
      return quantOf(c) === 'one' ? `(r) => pick(r.doc, ${args})` : `(r) => pickAll(r.doc, ${args})`;
    }
    case 'js': {
      const expr = (c.expr || '').trim();
      if (!expr) throw new Error(where + 'chưa có biểu thức');
      try { new Function(...JS_VARS, '$', '$$', 'prev', `return (${expr});`); } catch (e) { throw new Error(where + e.message); }
      // Only what the expression uses, so a JSON response is not parsed as HTML for nothing
      const needDoc = usesName(expr, 'doc') || usesName(expr, '$') || usesName(expr, '$$');
      const vars = JS_VARS.filter((v) => (v === 'doc' ? needDoc : usesName(expr, v)));
      const pre = [
        vars.length ? `const { ${vars.join(', ')} } = r;` : '',
        usesName(expr, '$') ? 'const $ = (s) => doc?.querySelector(s);' : '',
        usesName(expr, '$$') ? 'const $$ = (s) => [...(doc?.querySelectorAll(s) ?? [])];' : '',
        usesName(expr, 'prev') ? 'const prev = p?.json;' : '',
      ].filter(Boolean).join(' ');
      return pre ? `(r, p) => { ${pre} return (${expr}); }` : `() => (${expr})`;
    }
    default: {
      let path;
      try { path = parsePath(p); } catch (e) { throw new Error(where + e.message); }
      if (path.includes(null)) return `(r) => getAll(r.json, ${js(path)})`;
      return path.length ? `(r) => get(r.json, ${js(path)})` : '(r) => r.json';
    }
  }
}

/** Source of `(v, last, first) => boolean`. */
function testSource(c, where) {
  const op = opOf(c);
  const raw = String(c.value ?? '');
  const q = quantOf(c);
  if (OP[op].value && !raw.trim() && op !== 'eq' && op !== 'ne') throw new Error(where + 'chưa có giá trị để so');
  if (q !== 'one' && OP[op].relative && op !== 'changed') throw new Error(where + `"${OP[op].name}" chỉ dùng với một giá trị, không dùng với nhiều phần tử`);
  if (op === 'changed') return '(v, last) => last !== NONE && !same(v, last)';
  let base;
  if (op === 'matches') {
    let r;
    try { r = parseRegex(raw); } catch (e) { throw new Error(where + 'regex sai: ' + e.message); }
    base = `((re) => (v) => v != null && re.test(typeof v === 'object' ? JSON.stringify(v) : String(v)))(new RegExp(${js(r.source)}, ${js(r.flags)}))`;
  } else {
    const x = js(parseLiteral(raw));
    const pct = Number(String(raw).replace(',', '.').replace('%', ''));
    if ((op === 'incPct' || op === 'decPct') && !(pct > 0)) throw new Error(where + 'phần trăm phải là số lớn hơn 0');
    base = {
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
      inc: '(v, last) => last !== NONE && num(v) > num(last)',
      dec: '(v, last) => last !== NONE && num(v) < num(last)',
      incPct: `(v, last, first) => first !== NONE && num(first) !== 0 && (num(v) - num(first)) / Math.abs(num(first)) * 100 >= ${pct}`,
      decPct: `(v, last, first) => first !== NONE && num(first) !== 0 && (num(first) - num(v)) / Math.abs(num(first)) * 100 >= ${pct}`,
    }[op];
  }
  if (q === 'one') return base;
  const n = Math.max(1, Math.floor(Number(c.quantN) || 1));
  return {
    any: `((t) => (v) => Array.isArray(v) && v.some((x) => t(x)))(${base})`,
    all: `((t) => (v) => Array.isArray(v) && v.length > 0 && v.every((x) => t(x)))(${base})`,
    none: `((t) => (v) => !Array.isArray(v) || !v.some((x) => t(x)))(${base})`,
    atLeast: `((t) => (v) => Array.isArray(v) && v.filter((x) => t(x)).length >= ${n})(${base})`,
  }[q];
}

/** Source of the CONDITIONS array: [{ label, read(r, p), test(v, last, first), el? }]. Throws, naming the condition, when one is invalid. */
export function conditionsSource(conds, env = 'api') {
  const lines = conds.map((c, n) => {
    const where = `Điều kiện ${n + 1}: `;
    const el = c.source === 'el' && !PICK[c.pick]?.single ? ', el: 1' : '';
    return `  { label: ${js(conditionLabel(c))}, read: ${readSource(c, where, env)}, test: ${testSource(c, where)}${el} },`;
  });
  return lines.length ? `[\n${lines.join('\n')}\n]` : '[]';
}

const uniqueLabels = (rows, labelOf) => {
  const seen = new Map();
  return rows.map((c) => {
    let label = labelOf(c);
    const k = seen.get(label) || 0;
    seen.set(label, k + 1);
    return k ? label + ' (' + (k + 1) + ')' : label;
  });
};

/** Source of the RECORDS array: [{ label, read(r, p), el? }], values saved with every check. */
export function recordsSource(records, env = 'api') {
  const labels = uniqueLabels(records, (c) => (c.label || '').trim() || readLabel(c));
  const lines = records.map((c, n) => {
    const el = c.source === 'el' && !PICK[c.pick]?.single ? ', el: 1' : '';
    return `  { label: ${js(labels[n])}, read: ${readSource({ ...c, quant: c.quant === 'one' ? 'one' : c.quant ? 'any' : 'one' }, `Giá trị ghi lại ${n + 1}: `, env)}${el} },`;
  });
  return lines.length ? `[\n${lines.join('\n')}\n]` : '[]';
}

/** Variables a pre-request step takes from its response: [{ name, read(r) }]. */
export function extractsSource(extracts, where, env = 'api') {
  return '[' + extracts.map((x, n) => {
    const name = (x.name || '').trim();
    if (!/^[A-Za-z_][\w]*$/.test(name)) throw new Error(`${where}biến ${n + 1} cần tên kiểu chữ_số, vd. token`);
    return `{ name: ${js(name)}, read: ${readSource(x, `${where}biến "${name}": `, env)} }`;
  }).join(', ') + ']';
}

// Helpers, each pasted into the script only when the generated code uses it.
export const HELPERS = {
  get: { deps: [], src: `const get = (o, path) => path.reduce((v, k) => (v == null ? undefined
    : typeof k === 'number' && k < 0 && Array.isArray(v) ? v[v.length + k] : v[k]), o);` },
  getAll: { deps: [], src: `const getAll = (o, path) => path.reduce((vs, k) => vs.flatMap((v) => (v == null ? []
    : k === null ? (Array.isArray(v) ? v : typeof v === 'object' ? Object.values(v) : [])
    : [typeof k === 'number' && k < 0 && Array.isArray(v) ? v[v.length + k] : v[k]])), [o]).filter((v) => v !== undefined);` },
  same: { deps: [], src: `const same = (a, b) => a === b
    || (a != null && b != null && typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b))
    || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));` },
  has: { deps: ['same'], src: `const has = (a, b) => (typeof a === 'string' ? a.includes(String(b))
    : Array.isArray(a) ? a.some((x) => same(x, b))
    : a != null && typeof a === 'object' ? Object.prototype.hasOwnProperty.call(a, b) : false);` },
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
  num: { deps: ['toNum'], src: `const num = (x) => (typeof x === 'number' ? x : typeof x === 'boolean' ? Number(x)
    : typeof x === 'string' && x.trim() !== '' ? (Number.isFinite(Number(x)) ? Number(x) : toNum(x)) : NaN);` },
  pickEl: { deps: ['toNum'], src: `const pickEl = (e, what, attr) => {
    if (what === 'html') return e.innerHTML;
    if (what === 'value') return 'value' in e ? e.value : e.getAttribute('value');
    if (what === 'attr') return e.getAttribute(attr);
    const t = (e.innerText ?? e.textContent ?? '').replace(/\\s+/g, ' ').trim();
    return what === 'number' ? toNum(t) : t;
  };` },
  pick: { deps: ['pickEl'], src: `const pick = (doc, sel, what, attr) => {
    if (!doc) return undefined;
    if (what === 'count') return doc.querySelectorAll(sel).length;
    const e = doc.querySelector(sel);
    if (what === 'exists') return !!e;
    return e ? pickEl(e, what, attr) : undefined;
  };` },
  pickAll: { deps: ['pickEl'], src: `const pickAll = (doc, sel, what, attr) => (doc ? [...doc.querySelectorAll(sel)].map((e) => pickEl(e, what, attr)) : []);` },
};

/** The helper definitions the given code calls (with what they need), in a stable order. */
export function helpersFor(code) {
  const need = new Set();
  const add = (n) => { if (need.has(n)) return; need.add(n); HELPERS[n].deps.forEach(add); };
  for (const n of Object.keys(HELPERS)) if (new RegExp(`(^|[^\\w$.])${n}\\(`).test(code)) add(n);
  return Object.keys(HELPERS).filter((n) => need.has(n)).map((n) => HELPERS[n].src).join('\n  ');
}

// ---------- fields of a sample response ----------

export const keyPath = (base, k) => (/^[A-Za-z_$][\w$]*$/.test(k) ? (base ? base + '.' + k : k) : base + '[' + JSON.stringify(k) + ']');
const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/**
 * Every field of a JSON value, for building conditions by clicking: [{ path, type, samples, many, count, length }].
 * Items of arrays are merged under "[*]" (many: true); objects themselves are not listed, only what they hold.
 */
export function listFields(value, { max = 500, depth = 10, perArray = 100 } = {}) {
  const out = new Map();
  const visit = (v, path, many, d) => {
    const type = typeOf(v);
    if (path) {
      let f = out.get(path);
      if (!f) {
        if (out.size >= max) return;
        f = { path, type, samples: [], many, count: 0 };
        out.set(path, f);
      }
      f.count++;
      if (f.type !== type && type !== 'null') f.type = f.type === 'null' ? type : 'mixed';
      if (type !== 'object' && type !== 'array' && f.samples.length < 3 && !f.samples.some((s) => s === v)) f.samples.push(v);
      if (type === 'array') f.length = Math.max(f.length || 0, v.length);
    }
    if (d >= depth) return;
    if (Array.isArray(v)) v.slice(0, perArray).forEach((x) => visit(x, path + '[*]', true, d + 1));
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) visit(v[k], keyPath(path, k), many, d + 1);
  };
  visit(value, '', false, 0);
  return [...out.values()].filter((f) => f.type !== 'object');
}

/**
 * Where each field of a JSON text is written: Map path → first line (0-based), paths as listFields gives them
 * (array items under "[*]"). Used to keep the field list in step with the JSON being scrolled. Tolerates bad JSON.
 */
export function fieldLines(text) {
  const lines = new Map();
  const stack = [];
  const mark = (p) => { if (p && !lines.has(p)) lines.set(p, line); };
  const here = () => { const top = stack[stack.length - 1]; return !top ? '' : top.arr ? top.path + '[*]' : keyPath(top.path, top.key ?? ''); };
  let line = 0;
  for (let i = 0, n = text.length; i < n; i++) {
    const ch = text[i];
    const top = stack[stack.length - 1];
    if (ch === '\n') line++;
    else if (ch === '"') {
      let j = i + 1;
      while (j < n && text[j] !== '"' && text[j] !== '\n') j += text[j] === '\\' ? 2 : 1;
      if (top && !top.arr && top.expectKey) {
        try { top.key = JSON.parse(text.slice(i, j + 1)); } catch { top.key = text.slice(i + 1, j); }
        top.expectKey = false;
        mark(here());
      } else mark(here());
      i = j;
    } else if (ch === '{' || ch === '[') {
      const p = here();
      mark(p);
      stack.push({ arr: ch === '[', path: p, expectKey: ch === '{', key: null });
    } else if (ch === '}' || ch === ']') stack.pop();
    else if (ch === ',') { if (top && !top.arr) top.expectKey = true; }
    else if (top?.arr && /[-\dtfn]/.test(ch)) {
      mark(top.path + '[*]');
      while (i + 1 < n && /[\w.+-]/.test(text[i + 1])) i++;
    }
  }
  return lines;
}

const sampleText = (s) => (typeof s === 'string' ? s : JSON.stringify(s));

/** A sensible first condition for a field (the user then adjusts op / value). */
export function suggestCondition(f) {
  const s = f.samples[0];
  const quant = f.many ? { quant: 'any' } : {};
  if (f.type === 'array') return f.many ? { source: 'json', path: f.path, op: 'exists', ...quant } : { source: 'json', path: f.path + '.length', op: 'gt', value: String(f.length ?? 0) };
  if (f.type === 'number') return { source: 'json', path: f.path, op: 'lt', value: String(s), ...quant };
  if (f.type === 'boolean') return { source: 'json', path: f.path, op: 'eq', value: String(s), ...quant };
  if (f.type === 'string') return s.length <= 120 ? { source: 'json', path: f.path, op: 'eq', value: s, ...quant } : { source: 'json', path: f.path, op: 'changed' };
  return { source: 'json', path: f.path, op: 'exists', ...quant };
}

/** A recorded value (log column) for a field. */
export function suggestRecord(f) {
  const last = f.path.replace(/\[\*\]/g, '').split(/[.[\]"]+/).filter(Boolean).pop() || f.path;
  if (f.type === 'array' && !f.many) return { label: last + ' (số mục)', source: 'json', path: f.path + '.length' };
  return { label: last, source: 'json', path: f.path, ...(f.many ? { quant: 'any' } : {}) };
}
export const fieldSample = (f) => (f.type === 'array' ? `[${f.length ?? 0} mục]` : f.samples.map(sampleText).join(' · '));

/** Compiles conditions (and recorded values) exactly as the script does, to try them on a sample response. */
export function compileConditions(conds, records = [], env = 'api') {
  const list = conditionsSource(conds, env), recs = recordsSource(records, env);
  return new Function(`const NONE = Symbol('none');\n  ${helpersFor(list + recs)}\n  return { NONE, list: ${list}, records: ${recs} };`)();
}

/** What conditions see: { status, ok, headers, text, json, doc, vars }. doc is the text parsed as HTML, made on first use. */
export function responseOf(text, status = 200, headers = {}) {
  let json, doc;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return {
    status, ok: status >= 200 && status < 300, headers, text, json, vars: {},
    get doc() { return (doc ??= typeof DOMParser === 'undefined' ? undefined : new DOMParser().parseFromString(text, 'text/html')); },
  };
}

/** Runs compiled conditions over successive responses, keeping the previous / first values like the script does. */
export function evaluate(compiled, responses, mode = 'all', streak = 1) {
  const last = compiled.list.map(() => compiled.NONE);
  const first = compiled.list.map(() => compiled.NONE);
  let prevR, run = 0;
  return responses.map((r, n) => {
    r.n = n + 1;
    const results = compiled.list.map((c, i) => {
      let value, pass = false, error = '';
      try { value = c.read(r, prevR); pass = !!c.test(value, last[i], first[i]); } catch (e) { error = e.message; }
      last[i] = value;
      if (first[i] === compiled.NONE && value !== undefined) first[i] = value;
      return { label: c.label, value, pass, error };
    });
    const values = Object.fromEntries(compiled.records.map((c) => { try { return [c.label, c.read(r, prevR)]; } catch (e) { return [c.label, '⚠ ' + e.message]; } }));
    prevR = r;
    const raw = results.length > 0 && (mode === 'any' ? results.some((x) => x.pass) : results.every((x) => x.pass));
    run = raw ? run + 1 : 0;
    return { results, values, matched: raw && run >= streak, raw };
  });
}
