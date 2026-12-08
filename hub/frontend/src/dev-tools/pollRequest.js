// Request parsing for the "Gọi API lặp" tab: cURL (bash / cmd), "Copy as fetch", or a bare URL.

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

