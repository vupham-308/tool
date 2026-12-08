import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Copy from './Copy.jsx';
import { MARK_STYLE, fill, findVars, highlight, lineCol, lint, tokenize, varNames } from './htmlTemplate.js';

const STORE = 'dev-tools.html';
const STORE_VARS = 'dev-tools.html.vars';
const WIDTHS = [
  { id: 'fit', label: 'Vừa khung', w: 0 },
  { id: 'tablet', label: 'Máy tính bảng', w: 768 },
  { id: 'mobile', label: 'Điện thoại', w: 375 },
];
const INDENT = '  ';

const load = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };

/** Code editor: a transparent textarea over a colored copy of the same text, with line numbers. */
function Editor({ value, onChange, html, editorRef, label }) {
  const pre = useRef(null);
  const gutter = useRef(null);
  const pendingSel = useRef(null);
  const tabTrap = useRef(true); // Esc releases Tab so keyboard users can leave the editor
  const lines = useMemo(() => value.split('\n').length, [value]);

  const sync = () => {
    const t = editorRef.current;
    if (!t) return;
    pre.current.style.transform = `translate(${-t.scrollLeft}px, ${-t.scrollTop}px)`;
    gutter.current.style.transform = `translateY(${-t.scrollTop}px)`;
  };
  useLayoutEffect(() => {
    sync();
    if (pendingSel.current) {
      const [a, b] = pendingSel.current;
      pendingSel.current = null;
      editorRef.current.setSelectionRange(a, b);
    }
  });

  const edit = (next, a, b = a) => { pendingSel.current = [a, b]; onChange(next); };

  const onKey = (e) => {
    const t = e.currentTarget;
    const { selectionStart: s, selectionEnd: en } = t;
    if (e.key === 'Escape') { tabTrap.current = false; return; }
    if (e.key === 'Tab' && tabTrap.current && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      if (!e.shiftKey && s === en) { edit(value.slice(0, s) + INDENT + value.slice(en), s + INDENT.length); return; }
      // Indent / outdent every selected line
      const block = value.slice(lineStart, en);
      const out = e.shiftKey ? block.replace(/^( {1,2}|\t)/gm, '') : block.replace(/^/gm, INDENT);
      const firstShift = e.shiftKey ? -(block.match(/^( {1,2}|\t)/)?.[0].length || 0) : INDENT.length;
      edit(value.slice(0, lineStart) + out + value.slice(en), Math.max(lineStart, s + firstShift), en + out.length - block.length);
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      // Keep the indentation of the current line, one more after an opening tag
      e.preventDefault();
      const lineStart = value.lastIndexOf('\n', s - 1) + 1;
      const indent = /^[ \t]*/.exec(value.slice(lineStart, s))[0];
      const before = value.slice(lineStart, s);
      const opened = /<([a-zA-Z][\w-]*)(\s[^<>]*)?>\s*$/.exec(before);
      const voidish = opened && /^(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)$/i.test(opened[1]);
      const extra = opened && !voidish ? INDENT : '';
      const closeNext = extra && value.slice(en).startsWith('</');
      const ins = '\n' + indent + extra + (closeNext ? '\n' + indent : '');
      edit(value.slice(0, s) + ins + value.slice(en), s + 1 + indent.length + extra.length);
    }
  };

  return (
    <div className="ed">
      <div className="ed-gutter" aria-hidden="true">
        <div ref={gutter}>{Array.from({ length: lines }, (_, i) => <span key={i}>{i + 1}</span>)}</div>
      </div>
      <div className="ed-main">
        <pre ref={pre} className="ed-hl" aria-hidden="true" dangerouslySetInnerHTML={{ __html: html }} />
        <textarea ref={editorRef} className="ed-in" spellCheck={false} autoCapitalize="off" autoComplete="off" wrap="off"
          value={value} aria-label={label}
          placeholder={'Dán hoặc gõ HTML. Biến viết dạng {userName}, {{orderId}} hoặc ${total} — không bị báo lỗi, điền giá trị ở dưới.'}
          onChange={(e) => onChange(e.target.value)} onScroll={sync} onKeyDown={onKey}
          onFocus={() => { tabTrap.current = true; }} />
      </div>
    </div>
  );
}

export default function HtmlTool() {
  const [src, setSrc] = useState(() => load(STORE, ''));
  const [values, setValues] = useState(() => { try { return JSON.parse(load(STORE_VARS, '{}')) || {}; } catch { return {}; } });
  const [width, setWidth] = useState('fit');
  const [scripts, setScripts] = useState(false);
  const [markEmpty, setMarkEmpty] = useState(true);
  const [jsonOpen, setJsonOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');
  const [jsonErr, setJsonErr] = useState('');
  const editor = useRef(null);
  const text = useDeferredValue(src);

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (src.length < 500_000) localStorage.setItem(STORE, src);
        localStorage.setItem(STORE_VARS, JSON.stringify(values));
      } catch { /* storage full */ }
    }, 400);
    return () => clearTimeout(t);
  }, [src, values]);

  // The editor's colors follow every keystroke (cheap); the checks and preview use the deferred text
  const colored = useMemo(() => {
    const tokens = tokenize(src);
    const vars = findVars(src, tokens);
    return highlight(src, tokens, vars, src === text ? lint(src, tokens) : []);
  }, [src, text]);

  const r = useMemo(() => {
    const tokens = tokenize(text);
    const vars = findVars(text, tokens);
    return { tokens, vars, names: varNames(vars), problems: lint(text, tokens) };
  }, [text]);

  const preview = useMemo(() => fill(text, values, { mark: markEmpty, tokens: r.tokens, vars: r.vars }) + (markEmpty && r.vars.length ? MARK_STYLE : ''),
    [text, values, markEmpty, r]);
  const filled = useMemo(() => fill(text, values, { tokens: r.tokens, vars: r.vars }), [text, values, r]);
  const missing = r.names.filter((n) => !values[n]).length;
  const counts = useMemo(() => {
    const c = new Map();
    for (const v of r.vars) c.set(v.name, (c.get(v.name) || 0) + 1);
    return c;
  }, [r]);

  const jump = (at, end = at + 1) => {
    const t = editor.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(at, Math.min(end, t.value.length));
    const { line } = lineCol(t.value, at);
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 20;
    t.scrollTop = Math.max(0, (line - 4) * lh);
  };
  const pos = (at) => { const { line, col } = lineCol(text, at); return `dòng ${line}:${col}`; };
  const firstUse = (name) => r.vars.find((v) => v.name === name);

  const setVal = (name, v) => setValues((o) => ({ ...o, [name]: v }));
  const sampleJson = () => JSON.stringify(Object.fromEntries(r.names.map((n) => [n, values[n] ?? ''])), null, 2);
  const applyJson = () => {
    try {
      const o = JSON.parse(jsonText);
      if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Cần một object, ví dụ {"userName": "An"}');
      // Nested objects fill dotted names: {"user": {"name": "An"}} -> {user.name}
      const flat = {};
      const walk = (obj, prefix) => {
        for (const [k, v] of Object.entries(obj)) {
          if (v && typeof v === 'object' && !Array.isArray(v)) walk(v, prefix + k + '.');
          else flat[prefix + k] = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
        }
      };
      walk(o, '');
      setValues((old) => ({ ...old, ...flat }));
      setJsonErr('');
      setJsonOpen(false);
    } catch (e) {
      setJsonErr(e.message);
    }
  };

  const download = () => {
    const url = URL.createObjectURL(new Blob([filled], { type: 'text/html;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'trang.html' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const errors = r.problems.filter((p) => p.level === 'error').length;
  const warns = r.problems.length - errors;
  const w = WIDTHS.find((x) => x.id === width);

  return (
    <div className="htmlr">
      <div className="toolbar">
        <div className="seg" role="radiogroup" aria-label="Khổ xem trước">
          {WIDTHS.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={x.id === width} onClick={() => setWidth(x.id)}>{x.label}</button>
          ))}
        </div>
        <label className="check"><input type="checkbox" checked={markEmpty} onChange={(e) => setMarkEmpty(e.target.checked)} /> Tô biến chưa có giá trị</label>
        <label className="check" title="Chạy trong khung cách ly: không đọc được trang này, cookie hay tài khoản của bạn">
          <input type="checkbox" checked={scripts} onChange={(e) => setScripts(e.target.checked)} /> Cho chạy JavaScript
        </label>
        <span className="grow" />
        {src && <button type="button" className="btn ghost small" onClick={() => setSrc('')}>Xoá</button>}
      </div>

      <div className="split html-split">
        <div className="pane">
          <div className="pane-head">
            <h2>HTML</h2>
            <span className="grow" />
            {src && <span className="muted small">{src.split('\n').length.toLocaleString('vi')} dòng</span>}
          </div>
          <Editor value={src} onChange={setSrc} html={colored} editorRef={editor} label="Mã HTML" />
          <p className="muted small ed-hint"><kbd>Tab</kbd> thụt lề · <kbd>Shift</kbd>+<kbd>Tab</kbd> lùi lề · <kbd>Esc</kbd> rồi <kbd>Tab</kbd> để rời ô soạn</p>
        </div>
        <div className="pane">
          <div className="pane-head">
            <h2>Xem trước</h2>
            <span className="grow" />
            <Copy text={text.trim() ? filled : ''} label="Sao chép HTML đã điền" className="btn ghost small" />
            <button type="button" className="btn small" disabled={!text.trim()} onClick={download}>Tải .html</button>
          </div>
          <div className={'stage' + (w.w ? ' framed' : '')}>
            {text.trim() ? (
              <iframe title="Xem trước HTML" className="render" style={w.w ? { width: w.w } : undefined}
                sandbox={scripts ? 'allow-scripts allow-modals' : ''} srcDoc={preview} referrerPolicy="no-referrer" />
            ) : <p className="muted stage-empty">Trang hiện ở đây khi bạn nhập HTML.</p>}
          </div>
        </div>
      </div>

      {text.trim() && (
        <div className={'status ' + (errors ? 'bad' : warns ? 'warn' : 'ok')} role="status">
          <b>{errors ? `${errors} lỗi cấu trúc` : warns ? `Hợp lệ, ${warns} lưu ý` : 'Cấu trúc HTML hợp lệ.'}</b>{' '}
          <span className="muted">
            {r.names.length ? `${r.names.length} biến được nhận diện${missing ? `, ${missing} chưa có giá trị` : ''} — không tính là lỗi.` : 'Không có biến.'}
          </span>
        </div>
      )}
      {r.problems.length > 0 && (
        <details className="fixes" open={r.problems.length <= 12}>
          <summary>Chi tiết ({r.problems.length})</summary>
          <ol>
            {r.problems.map((p, i) => (
              <li key={i} className={p.level}>
                <button type="button" className="linkish" onClick={() => jump(p.at, p.end)}>{pos(p.at)}</button> {p.msg}
              </li>
            ))}
          </ol>
        </details>
      )}

      {r.names.length > 0 && (
        <section className="vars" aria-label="Giá trị của biến">
          <div className="pane-head">
            <h2>Biến ({r.names.length})</h2>
            <span className="grow" />
            <button type="button" className="btn ghost small" onClick={() => { setJsonText(sampleJson()); setJsonErr(''); setJsonOpen((o) => !o); }}>
              {jsonOpen ? 'Đóng JSON' : 'Điền bằng JSON'}
            </button>
            <Copy text={sampleJson()} label="Sao chép JSON mẫu" />
            <button type="button" className="btn ghost small" disabled={!r.names.some((n) => values[n])}
              onClick={() => setValues((o) => { const n = { ...o }; r.names.forEach((k) => delete n[k]); return n; })}>Xoá giá trị</button>
          </div>
          {jsonOpen && (
            <div className="var-json">
              <textarea className="code" spellCheck={false} value={jsonText} onChange={(e) => setJsonText(e.target.value)}
                aria-label="Giá trị biến dạng JSON" rows={Math.min(12, r.names.length + 3)} />
              <div className="toolbar">
                <button type="button" className="btn small" onClick={applyJson}>Áp dụng</button>
                <span className="muted small">Object lồng nhau điền cho biến có dấu chấm: {'{"user": {"name": "An"}}'} → {'{user.name}'}</span>
              </div>
              {jsonErr && <p className="status bad">JSON lỗi: {jsonErr}</p>}
            </div>
          )}
          <div className="var-grid">
            {r.names.map((n) => {
              const v = firstUse(n);
              return (
                <label key={n} className="var">
                  <span className="var-name">
                    <button type="button" className="linkish mono" title="Tới chỗ dùng đầu tiên" onClick={(e) => { e.preventDefault(); jump(v.start, v.end); }}>{v.raw}</button>
                    {counts.get(n) > 1 && <small className="muted">×{counts.get(n)}</small>}
                  </span>
                  <input type="text" value={values[n] ?? ''} placeholder="(chưa có giá trị)" onChange={(e) => setVal(n, e.target.value)} />
                </label>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
