// Lenient JSON reader: reads "almost JSON" (missing or extra brackets, commas, quotes, comments, Python literals...),
// writes down every fix it made, and prints the result back as strict JSON. Pure, no DOM: tested in test/dev-tools.test.js.
//
// How it works: a recursive-descent reader that never gives up. At each step it looks at the next character and, when
// it is not what JSON expects, picks the most likely intent instead of failing:
//   missing } / ] at the end            -> closed automatically
//   ] where } was expected (or ⟷)       -> if an outer container is the other kind, the inner one was left open;
//                                          otherwise it is a typo and is swapped
//   "key": inside an array               -> the array was left open (when an object is around it)
//   { inside an object where a key goes  -> the object was left open (when an array is around it)
//   two values with no comma             -> comma added;  ,, / leading / trailing comma -> removed
//   'single', “smart” quotes, unquoted keys / words -> double-quoted
//   // and /* */ comments, text before / after the JSON, ``` fences -> removed
//   True / False / None / undefined / NaN -> true / false / null
//   +1, 01, .5, 5., 0x1F                -> 1, 1, 0.5, 5, 31
//   string not closed before a line that starts a new key / ends the container -> closed there
//   characters that cannot start anything -> skipped
// Values are kept as a small tree (numbers as text) so long numbers and duplicate keys survive the round trip.

/** @typedef {{t:'o', entries:[string, Node][]} | {t:'a', items:Node[]} | {t:'s', v:string} | {t:'n'|'l', raw:string}} Node */

const NUM = /[+-]?(?:0[xX][\da-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/y;
const BARE_KEY = /[^\s:,{}[\]"'=“”]+/y;
const BARE_WORD = /[^,{}[\]\n\r]+/y;
const KEY_AHEAD = /\s*(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|[A-Za-z_$][\w$-]*)\s*:/y;
const MAX_DEPTH = 5000;

class Reader {
  constructor(s, start) {
    this.s = s;
    this.i = start;
    this.fixes = [];
    this.stack = [];   // closers of the open containers, innermost last
  }

  fix(msg, at = this.i) { this.fixes.push({ at, msg }); }

  /** Whitespace and comments. */
  ws() {
    const s = this.s;
    for (;;) {
      const c = s[this.i];
      if (c === ' ' || c === '\n' || c === '\r' || c === '\t') { this.i++; continue; }
      if (c === undefined) return;
      if (c === '/' && s[this.i + 1] === '/') {
        this.fix('Bỏ chú thích //');
        const e = s.indexOf('\n', this.i);
        this.i = e < 0 ? s.length : e;
        continue;
      }
      if (c === '/' && s[this.i + 1] === '*') {
        this.fix('Bỏ chú thích /* */');
        const e = s.indexOf('*/', this.i + 2);
        this.i = e < 0 ? s.length : e + 2;
        continue;
      }
      if (/\s/.test(c)) { this.fix('Bỏ khoảng trắng lạ (U+' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + ')'); this.i++; continue; }
      return;
    }
  }

  /** True when an enclosing container (not the current one) closes with `closer`. */
  outerIs(closer) { return this.stack.lastIndexOf(closer, this.stack.length - 2) >= 0; }

  value() {
    this.ws();
    const s = this.s;
    const c = s[this.i];
    if (c === undefined) { this.fix('Thiếu giá trị, điền null'); return { t: 'l', raw: 'null' }; }
    if (c === ',' || c === '}' || c === ']') { this.fix('Thiếu giá trị, điền null'); return { t: 'l', raw: 'null' }; }
    if (c === '{') return this.obj();
    if (c === '[') return this.arr();
    if (c === '"' || c === "'" || c === '`' || c === '“' || c === '”') return this.str();
    if (/[-+.\d]/.test(c)) {
      const n = this.num();
      if (n) return n;
    }
    if (/[\p{L}_$]/u.test(c)) return this.word();
    this.fix('Bỏ ký tự thừa “' + c + '”');
    this.i++;
    return this.value();
  }

  num() {
    const s = this.s;
    NUM.lastIndex = this.i;
    const m = NUM.exec(s);
    if (!m) return null;
    const end = this.i + m[0].length;
    // "2024-01-01", "12px": not a number, read as a word
    if (end < s.length && !/[\s,\]}:/]/.test(s[end])) return this.word();
    let raw = m[0];
    const at = this.i;
    this.i = end;
    const neg = raw[0] === '-';
    let body = raw.replace(/^[+-]/, '');
    if (/^0[xX]/.test(body)) body = BigInt(body).toString();
    else {
      body = body.replace(/^0+(?=\d)/, '');
      if (body[0] === '.') body = '0' + body;
      body = body.replace(/\.(?=$|[eE])/, '');
    }
    const fixed = (neg ? '-' : '') + body;
    if (fixed !== raw) this.fix('Sửa số ' + raw + ' thành ' + fixed, at);
    return { t: 'n', raw: fixed };
  }

  /** A bare word: a literal (true, None...) or text that needs quotes. */
  word() {
    const s = this.s;
    const at = this.i;
    BARE_WORD.lastIndex = this.i;
    const m = BARE_WORD.exec(s);
    // Stop at ":" too when it would start a key on the same line ("a: 1, b: 2" in an array is rare; keep it simple)
    const raw = m[0].replace(/\s+$/, '');
    this.i = at + raw.length;
    const lw = raw.toLowerCase();
    if (raw === 'true' || raw === 'false' || raw === 'null') return { t: 'l', raw };
    if (lw === 'true' || lw === 'false' || lw === 'null') { this.fix('Đổi ' + raw + ' thành ' + lw, at); return { t: 'l', raw: lw }; }
    if (lw === 'none' || lw === 'nil' || lw === 'undefined' || lw === 'nan' || lw === 'infinity' || lw === '-infinity') {
      this.fix('Đổi ' + raw + ' thành null', at);
      return { t: 'l', raw: 'null' };
    }
    this.fix('Thêm ngoặc kép cho “' + (raw.length > 30 ? raw.slice(0, 30) + '…' : raw) + '”', at);
    return { t: 's', v: raw };
  }

  str() {
    const s = this.s;
    const start = this.i;
    const q = s[this.i];
    const closers = q === '“' || q === '”' ? '”“"' : q;
    if (q !== '"') this.fix('Đổi dấu nháy ' + q + ' thành "', start);
    this.i++;
    let out = '';
    let commaAt = -1;      // source index of a trailing "," inside the text so far
    let newlineFixed = false;
    for (;;) {
      const c = s[this.i];
      if (c === undefined) { this.fix('Thiếu dấu " đóng chuỗi, đã thêm', start); return { t: 's', v: out }; }
      if (closers.includes(c)) { this.i++; return { t: 's', v: out }; }
      if (c === '\\') {
        const n = s[this.i + 1];
        const esc = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', "'": "'", '`': '`' };
        if (n === 'u' && /^[\da-fA-F]{4}$/.test(s.substr(this.i + 2, 4))) {
          out += String.fromCharCode(parseInt(s.substr(this.i + 2, 4), 16));
          this.i += 6;
        } else if (n !== undefined && Object.hasOwn(esc, n)) {
          out += esc[n];
          this.i += 2;
        } else {
          this.fix('Escape không hợp lệ \\' + (n ?? '') + ', giữ nguyên dấu \\');
          out += '\\';
          this.i++;
        }
        commaAt = -1;
        continue;
      }
      if (c === '\n' || c === '\r') {
        // The closing quote is probably missing when the next line clearly starts something new
        const rest = s.slice(this.i, this.i + 300);
        const nextStartsNew = /^\s*(?:[}\]]|"[^"\n]*"\s*:|$)/.test(rest);
        if (commaAt >= 0 && (nextStartsNew || /^\s*["{[\d\-tfn]/.test(rest))) {
          this.fix('Thiếu dấu " đóng chuỗi, đã thêm', commaAt);
          const v = out.slice(0, out.length - (this.i - commaAt));
          this.i = commaAt;
          return { t: 's', v };
        }
        if (nextStartsNew) {
          this.fix('Thiếu dấu " đóng chuỗi, đã thêm');
          return { t: 's', v: out.replace(/\s+$/, '') };
        }
        if (!newlineFixed) { this.fix('Xuống dòng trong chuỗi, đổi thành \\n'); newlineFixed = true; }
      }
      if (c === ',') commaAt = this.i;
      else if (c !== ' ' && c !== '\t') commaAt = -1;
      out += c;
      this.i++;
    }
  }

  key() {
    const s = this.s;
    const c = s[this.i];
    if (c === '"' || c === "'" || c === '`' || c === '“' || c === '”') return this.str().v;
    BARE_KEY.lastIndex = this.i;
    const m = BARE_KEY.exec(s);
    if (!m) return null;
    this.fix('Thêm ngoặc kép cho khoá ' + m[0]);
    this.i += m[0].length;
    return m[0];
  }

  enter(closer) {
    if (this.stack.length >= MAX_DEPTH) throw new Error('JSON lồng quá sâu (hơn ' + MAX_DEPTH + ' tầng).');
    this.stack.push(closer);
  }

  obj() {
    const s = this.s;
    const open = this.i++;
    this.enter('}');
    const entries = [];
    let needSep = false;
    let commaAt = -1;
    for (;;) {
      this.ws();
      const c = s[this.i];
      if (c === undefined) { this.fix('Thiếu dấu } đóng, đã thêm', open); break; }
      if (c === '}' || c === ']') {
        if (commaAt >= 0) this.fix('Bỏ dấu phẩy thừa cuối', commaAt);
        if (c === '}') { this.i++; break; }
        if (this.outerIs(']')) { this.fix('Thiếu dấu } đóng, đã thêm', this.i); break; }   // ] belongs to the outer array
        this.fix('Đổi ] thành }');
        this.i++;
        break;
      }
      if (c === ',' || c === ';') {
        if (!needSep) this.fix('Bỏ dấu phẩy thừa');
        else { if (c === ';') this.fix('Đổi ; thành ,'); commaAt = this.i; needSep = false; }
        this.i++;
        continue;
      }
      // A new object where a key should be: this object was left open inside an array
      if ((c === '{' || c === '[') && this.outerIs(']')) { this.fix('Thiếu dấu } đóng, đã thêm', this.i); break; }
      if (needSep) this.fix('Thêm dấu phẩy còn thiếu');
      commaAt = -1;
      const keyAt = this.i;
      const k = this.key();
      if (k === null) { this.fix('Bỏ ký tự thừa “' + c + '”'); this.i++; continue; }
      this.ws();
      if (s[this.i] === ':') this.i++;
      else if (s[this.i] === '=') { this.fix('Đổi = thành :'); this.i++; }
      else this.fix('Thêm dấu : sau khoá', keyAt);
      entries.push([k, this.value()]);
      needSep = true;
    }
    this.stack.pop();
    return { t: 'o', entries };
  }

  arr() {
    const s = this.s;
    const open = this.i++;
    this.enter(']');
    const items = [];
    let needSep = false;
    let commaAt = -1;
    for (;;) {
      this.ws();
      const c = s[this.i];
      if (c === undefined) { this.fix('Thiếu dấu ] đóng, đã thêm', open); break; }
      if (c === ']' || c === '}') {
        if (commaAt >= 0) this.fix('Bỏ dấu phẩy thừa cuối', commaAt);
        if (c === ']') { this.i++; break; }
        if (this.outerIs('}')) { this.fix('Thiếu dấu ] đóng, đã thêm', this.i); break; }
        this.fix('Đổi } thành ]');
        this.i++;
        break;
      }
      if (c === ',' || c === ';') {
        if (!needSep) this.fix('Bỏ dấu phẩy thừa');
        else { if (c === ';') this.fix('Đổi ; thành ,'); commaAt = this.i; needSep = false; }
        this.i++;
        continue;
      }
      if (c === ':') { this.fix('Bỏ dấu : thừa'); this.i++; continue; }
      // "key": inside an array: the array was left open inside an object
      if (this.outerIs('}')) {
        KEY_AHEAD.lastIndex = this.i;
        if (KEY_AHEAD.test(s)) { this.fix('Thiếu dấu ] đóng, đã thêm', this.i); break; }
      }
      if (needSep) this.fix('Thêm dấu phẩy còn thiếu');
      commaAt = -1;
      items.push(this.value());
      needSep = true;
    }
    this.stack.pop();
    return { t: 'a', items };
  }
}

/** Where the JSON starts: inside a ``` fence, or from the first { / [ when prose comes before it. */
function findStart(src) {
  const fence = /```[a-zA-Z]*[ \t]*\r?\n?/.exec(src);
  if (fence) {
    const from = fence.index + fence[0].length;
    const close = src.indexOf('```', from);
    return { start: from, end: close < 0 ? src.length : close, note: 'Bỏ khung ``` bao quanh' };
  }
  const first = src.search(/\S/);
  if (first < 0) return { start: 0, end: src.length };
  if (/[{["'\d\-+.“/]/.test(src[first]) || /^(?:true|false|null)\b/i.test(src.slice(first, first + 5))) return { start: first, end: src.length };
  const brace = src.search(/[{[]/);
  if (brace > 0) return { start: brace, end: src.length, note: 'Bỏ chữ phía trước JSON' };
  return { start: first, end: src.length };
}

/**
 * Reads `src` leniently. Returns { tree, fixes: [{ at, msg }], error }.
 * tree is null (and error set) only when there is nothing JSON-like at all.
 */
export function repairJson(src) {
  src = String(src ?? '');
  const { start, end, note } = findStart(src);
  const r = new Reader(src.slice(0, end), start);
  if (note) r.fix(note, start);
  const values = [];
  try {
    for (;;) {
      r.ws();
      const c = r.s[r.i];
      if (c === undefined) break;
      if (c === '}' || c === ']') { r.fix('Bỏ dấu ngoặc thừa “' + c + '”'); r.i++; continue; }
      if (c === ',' || c === ';') { if (values.length) { r.i++; continue; } r.fix('Bỏ ký tự thừa “' + c + '”'); r.i++; continue; }
      if (values.length && c !== '{' && c !== '[') { r.fix('Bỏ phần thừa sau JSON'); break; }
      values.push(r.value());
    }
  } catch (e) {
    return { tree: null, fixes: r.fixes, error: e.message };
  }
  if (end < src.length && /\S/.test(src.slice(end + 3))) r.fix('Bỏ phần thừa sau JSON', end);
  if (!values.length) return { tree: null, fixes: r.fixes, error: 'Không có nội dung JSON.' };
  if (values.length > 1) r.fix('Gộp ' + values.length + ' giá trị gốc thành một mảng', start);
  return { tree: values.length > 1 ? { t: 'a', items: values } : values[0], fixes: r.fixes, error: '' };
}

/**
 * Prints a tree as JSON. indent: number of spaces, '\t', or 0 for one line.
 * sortKeys: keys in A–Z order (nested too).
 */
export function printJson(tree, { indent = 2, sortKeys = false } = {}) {
  const pad = typeof indent === 'string' ? indent : ' '.repeat(indent || 0);
  const nl = pad ? '\n' : '';
  const colon = pad ? ': ' : ':';
  const out = (n, ind) => {
    switch (n.t) {
      case 's': return JSON.stringify(n.v);
      case 'n': case 'l': return n.raw;
      case 'a': {
        if (!n.items.length) return '[]';
        const inner = ind + pad;
        return '[' + nl + n.items.map((x) => inner + out(x, inner)).join(',' + nl) + nl + ind + ']';
      }
      default: {
        if (!n.entries.length) return '{}';
        const inner = ind + pad;
        const list = sortKeys ? [...n.entries].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) : n.entries;
        return '{' + nl + list.map(([k, v]) => inner + JSON.stringify(k) + colon + out(v, inner)).join(',' + nl) + nl + ind + '}';
      }
    }
  };
  return out(tree, '');
}

/** 1-based line and column of index `at` in `s`. */
export function lineCol(s, at) {
  let line = 1;
  let last = -1;
  for (let i = 0; i < at && i < s.length; i++) if (s.charCodeAt(i) === 10) { line++; last = i; }
  return { line, col: at - last };
}

/** Index of the error in a JSON.parse message ("at position 12", "(line 2 column 5)"), or -1. */
export function errorIndex(s, message) {
  const p = /position (\d+)/.exec(message);
  if (p) return Number(p[1]);
  const lc = /line (\d+) column (\d+)/.exec(message);
  if (lc) {
    let i = 0;
    for (let l = 1; l < Number(lc[1]); l++) { i = s.indexOf('\n', i) + 1; if (i <= 0) return -1; }
    return i + Number(lc[2]) - 1;
  }
  return -1;
}
