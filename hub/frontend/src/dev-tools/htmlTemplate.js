// HTML Render: a small HTML tokenizer that knows template variables ({userName}, {{orderId}}, ${total}).
// Variables are opaque to the checker (never reported as errors), get their own color in the editor, and are
// filled from the form when rendering. No DOM needed, so it runs in node tests too.

/** Elements without a closing tag. */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
/** Closing tag may be left out (the browser closes them itself). */
const OPTIONAL = new Set(['html', 'head', 'body', 'p', 'li', 'dt', 'dd', 'option', 'optgroup', 'tr', 'td', 'th', 'thead', 'tbody', 'tfoot', 'colgroup', 'rt', 'rp']);
/** Content is text up to the matching closing tag. */
const RAW = new Set(['script', 'style', 'textarea', 'title']);
/** Inside these, <x/> really closes itself. */
const FOREIGN = new Set(['svg', 'math']);

const NAME = '[A-Za-z_\\u00C0-\\u1EF9][\\w.\\-\\u00C0-\\u1EF9]*';
const VAR = new RegExp(`\\$\\{\\s*(${NAME})\\s*\\}|\\{\\{\\s*(${NAME})\\s*\\}\\}|\\{(${NAME})\\}`, 'g');

/**
 * Split HTML into tokens: text, tag, comment, decl (<!doctype>, <?xml?>), raw (script/style/... content).
 * A '<' that does not start a tag (e.g. "a < b", "<{tag}>") stays text, like in a browser.
 */
export function tokenize(src) {
  const out = [];
  const n = src.length;
  let i = 0;
  let textStart = 0;
  const pushText = (end) => { if (end > textStart) out.push({ type: 'text', start: textStart, end }); };
  while (i < n) {
    if (src[i] !== '<') { i++; continue; }
    if (src.startsWith('<!--', i)) {
      pushText(i);
      const e = src.indexOf('-->', i + 4);
      const end = e < 0 ? n : e + 3;
      out.push({ type: 'comment', start: i, end, unclosed: e < 0 });
      i = textStart = end;
      continue;
    }
    if (src[i + 1] === '!' || src[i + 1] === '?') {
      pushText(i);
      const e = src.indexOf('>', i);
      const end = e < 0 ? n : e + 1;
      out.push({ type: 'decl', start: i, end });
      i = textStart = end;
      continue;
    }
    const m = /^<(\/?)([A-Za-z][\w:-]*)/.exec(src.slice(i, i + 80));
    if (!m) { i++; continue; }
    pushText(i);
    // Up to '>', skipping quoted attribute values (a quote only opens a value right after '=')
    let j = i + m[0].length;
    let q = null;
    let lastSig = '';
    while (j < n) {
      const c = src[j];
      if (q) { if (c === q) q = null; } else if ((c === '"' || c === "'") && lastSig === '=') q = c;
      else if (c === '>') break;
      if (!/\s/.test(c)) lastSig = c;
      j++;
    }
    const end = j < n ? j + 1 : n;
    const tag = {
      type: 'tag', start: i, end, nameEnd: i + m[0].length, name: m[2].toLowerCase(),
      closing: !!m[1], selfClose: j < n && src[j - 1] === '/', unclosed: j >= n, quote: q,
    };
    out.push(tag);
    i = textStart = end;
    if (!tag.closing && !tag.unclosed && !tag.selfClose && RAW.has(tag.name)) {
      const close = new RegExp(`</${tag.name}\\s*>`, 'ig');
      close.lastIndex = i;
      const cm = close.exec(src);
      const rawEnd = cm ? cm.index : n;
      if (rawEnd > i) out.push({ type: 'raw', start: i, end: rawEnd, name: tag.name });
      i = textStart = rawEnd;
    }
  }
  pushText(n);
  return out;
}

const tokenAt = (tokens, at) => {
  let lo = 0;
  let hi = tokens.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = tokens[mid];
    if (at < t.start) hi = mid - 1; else if (at >= t.end) lo = mid + 1; else return t;
  }
  return null;
};

/**
 * Template variables, in order: { name, start, end, raw, ctx } where ctx is the token type it sits in.
 * Inside <script>/<style> only {{name}} counts ({x} and ${x} there are code: "if (a) {go}", template literals).
 */
export function findVars(src, tokens = tokenize(src)) {
  const out = [];
  VAR.lastIndex = 0;
  let m;
  while ((m = VAR.exec(src))) {
    const t = tokenAt(tokens, m.index);
    if (!t || t.type === 'comment' || t.type === 'decl') continue;
    const code = t.type === 'raw' && (t.name === 'script' || t.name === 'style');
    if (code && m[2] === undefined) continue;
    out.push({ name: m[1] ?? m[2] ?? m[3], start: m.index, end: m.index + m[0].length, raw: m[0], ctx: t.type, tag: t.type === 'raw' ? t.name : '' });
  }
  return out;
}

/** Distinct variable names in order of first use. */
export const varNames = (vars) => [...new Set(vars.map((v) => v.name))];

/**
 * Structure problems: { at, end, msg, level: 'error'|'warn' }. Variables never count: a placeholder anywhere
 * (text, attribute value, unquoted attribute, tag position) is just text to the checker.
 */
export function lint(src, tokens = tokenize(src)) {
  const problems = [];
  const stack = [];
  const add = (t, msg, level = 'error') => problems.push({ at: t.start, end: t.end, msg, level });
  const inForeign = () => stack.some((o) => FOREIGN.has(o.name));
  for (const t of tokens) {
    if (t.type === 'comment' && t.unclosed) { add(t, 'Chú thích <!-- chưa được đóng bằng -->'); continue; }
    if (t.type !== 'tag') continue;
    if (t.unclosed) {
      add(t, `Thẻ <${t.closing ? '/' : ''}${t.name}> thiếu dấu >${t.quote ? ` (dấu ${t.quote} của giá trị thuộc tính chưa đóng)` : ''}`);
      continue;
    }
    if (VOID.has(t.name)) {
      if (t.closing) add(t, `</${t.name}> thừa: <${t.name}> không có thẻ đóng`, 'warn');
      continue;
    }
    if (!t.closing) {
      if (t.selfClose) {
        if (!inForeign() && !FOREIGN.has(t.name)) add(t, `<${t.name} /> không tự đóng trong HTML, cần </${t.name}>`, 'warn');
        continue;
      }
      stack.push(t);
      continue;
    }
    let k = stack.length - 1;
    while (k >= 0 && stack[k].name !== t.name) k--;
    if (k < 0) { add(t, `</${t.name}> không có thẻ mở tương ứng`); continue; }
    for (let x = stack.length - 1; x > k; x--) {
      if (!OPTIONAL.has(stack[x].name)) add(stack[x], `<${stack[x].name}> chưa được đóng trước </${t.name}>`);
    }
    stack.length = k;
  }
  for (const o of stack) if (!OPTIONAL.has(o.name)) add(o, `<${o.name}> chưa được đóng`);
  // Duplicate id (placeholders in an id are skipped: their value is not known yet)
  const ids = new Map();
  for (const t of tokens) {
    if (t.type !== 'tag' || t.closing) continue;
    const m = /\sid\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(src.slice(t.nameEnd, t.end));
    const id = m && (m[1] ?? m[2] ?? m[3]);
    if (!id || /[{}]/.test(id)) continue;
    if (ids.has(id)) add(t, `id="${id}" bị trùng (đã dùng ở thẻ <${ids.get(id)}> trước đó)`, 'warn');
    else ids.set(id, t.name);
  }
  return problems.sort((a, b) => a.at - b.at);
}

const escText = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const escAttr = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const MARK_CLASS = '__tpl-var';
export const MARK_STYLE = `<style>mark.${MARK_CLASS}{background:#FDE68A;color:#713F12;border-radius:4px;padding:0 3px;font:inherit;outline:1px dashed #D97706;outline-offset:-1px}</style>`;

/**
 * Fill variables. values: { name: string }; a name with no value (undefined or '') stays as written, or with
 * mark=true becomes a highlighted <mark> when it sits in text. Values are escaped for where they land
 * (text, attribute); in <script>/<style> they go in as written.
 */
export function fill(src, values = {}, { mark = false, tokens = tokenize(src), vars = findVars(src, tokens) } = {}) {
  let out = '';
  let last = 0;
  for (const v of vars) {
    out += src.slice(last, v.start);
    last = v.end;
    const val = values[v.name];
    const has = val !== undefined && val !== null && val !== '';
    if (v.ctx === 'tag') out += has ? escAttr(val) : v.raw;
    else if (v.ctx === 'raw') out += has ? (v.tag === 'script' || v.tag === 'style' ? String(val) : escText(val)) : v.raw;
    else if (has) out += escText(val);
    else out += mark ? `<mark class="${MARK_CLASS}" title="Biến chưa có giá trị">${escText(v.raw)}</mark>` : v.raw;
  }
  return out + src.slice(last);
}

/** 1-based line and column of an offset. */
export function lineCol(src, at) {
  let line = 1;
  let lineStart = 0;
  for (let i = 0; i < at && i < src.length; i++) if (src[i] === '\n') { line++; lineStart = i + 1; }
  return { line, col: at - lineStart + 1 };
}

/* ---------- editor coloring ---------- */
const C = { plain: 0, tag: 1, attr: 2, str: 3, com: 4, decl: 5, var: 6 };
const CLS = ['', 'h-tag', 'h-attr', 'h-str', 'h-com', 'h-decl', 'h-var'];
const ERR = 8;
const WARN = 16;

/** Editor overlay HTML: every character escaped and wrapped in spans by kind; problems get a wavy underline. */
export function highlight(src, tokens = tokenize(src), vars = findVars(src, tokens), problems = lint(src, tokens)) {
  const k = new Uint8Array(src.length);
  const paint = (a, b, c) => { for (let i = Math.max(0, a); i < b && i < src.length; i++) k[i] = c; };
  for (const t of tokens) {
    if (t.type === 'comment') paint(t.start, t.end, C.com);
    else if (t.type === 'decl') paint(t.start, t.end, C.decl);
    else if (t.type === 'tag') {
      paint(t.start, t.nameEnd, C.tag);
      const body = src.slice(t.nameEnd, t.end);
      const re = /([^\s"'>/=]+)(\s*=\s*("[^"]*"?|'[^']*'?|[^\s>]+))?/g;
      let m;
      while ((m = re.exec(body))) {
        const s = t.nameEnd + m.index;
        paint(s, s + m[1].length, C.attr);
        if (m[3]) paint(s + m[0].length - m[3].length, s + m[0].length, C.str);
      }
      if (!t.unclosed) paint(t.end - (t.selfClose ? 2 : 1), t.end, C.tag);
    }
  }
  for (const v of vars) paint(v.start, v.end, C.var);
  for (const p of problems) {
    const bit = p.level === 'warn' ? WARN : ERR;
    // Underline the tag itself (or the first line of it), not everything after an unclosed one
    const nl = src.indexOf('\n', p.at);
    const end = Math.min(p.end, nl < 0 ? src.length : nl);
    for (let i = p.at; i < end; i++) k[i] |= bit;
  }
  let html = '';
  let i = 0;
  while (i < src.length) {
    const c = k[i];
    let j = i + 1;
    while (j < src.length && k[j] === c) j++;
    const text = escText(src.slice(i, j));
    const cls = [CLS[c & 7], c & ERR ? 'h-err' : c & WARN ? 'h-warn' : ''].filter(Boolean).join(' ');
    html += cls ? `<span class="${cls}">${text}</span>` : text;
    i = j;
  }
  // A trailing newline needs something after it, or the overlay is one line shorter than the textarea
  return html + '\n';
}
