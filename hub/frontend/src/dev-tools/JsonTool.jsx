import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import Copy from './Copy.jsx';
import { errorIndex, lineCol, printJson, repairJson } from './jsonRepair.js';
import { highlightJson } from './jsonHighlight.js';

const STORE = 'dev-tools.json';
const INDENTS = { 2: '2 dấu cách', 4: '4 dấu cách', tab: 'Tab', 0: 'Một dòng' };

export default function JsonTool() {
  const [src, setSrc] = useState(() => { try { return localStorage.getItem(STORE) ?? ''; } catch { return ''; } });
  const [indent, setIndent] = useState('2');
  const [sortKeys, setSortKeys] = useState(false);
  const input = useRef(null);
  const text = useDeferredValue(src);

  useEffect(() => {
    const t = setTimeout(() => { try { if (src.length < 500_000) localStorage.setItem(STORE, src); } catch { /* full */ } }, 400);
    return () => clearTimeout(t);
  }, [src]);

  const r = useMemo(() => {
    if (!text.trim()) return null;
    let strictError = null;
    try { JSON.parse(text); } catch (e) { strictError = e.message; }
    const rep = repairJson(text);
    const out = rep.tree ? printJson(rep.tree, { indent: indent === 'tab' ? '\t' : Number(indent), sortKeys }) : '';
    return { strictError, ...rep, out };
  }, [text, indent, sortKeys]);

  const jump = (at) => {
    const t = input.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(at, Math.min(at + 1, t.value.length));
    // Scroll the textarea so the line is visible
    const { line } = lineCol(t.value, at);
    const lh = parseFloat(getComputedStyle(t).lineHeight) || 20;
    t.scrollTop = Math.max(0, (line - 4) * lh);
  };

  const errAt = r?.strictError ? errorIndex(text, r.strictError) : -1;
  const pos = (at) => { const { line, col } = lineCol(text, at); return `dòng ${line}:${col}`; };

  return (
    <div className="json">
      <div className="toolbar">
        <label className="opt">Thụt lề
          <select value={indent} onChange={(e) => setIndent(e.target.value)}>
            {Object.entries(INDENTS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="check"><input type="checkbox" checked={sortKeys} onChange={(e) => setSortKeys(e.target.checked)} /> Sắp xếp khoá A–Z</label>
        <span className="grow" />
        {src && <button type="button" className="btn ghost small" onClick={() => setSrc('')}>Xoá</button>}
      </div>

      <div className="split">
        <div className="pane">
          <div className="pane-head"><h2>Đầu vào</h2>{src && <span className="muted">{src.length.toLocaleString('vi')} ký tự</span>}</div>
          <textarea ref={input} className="code" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)}
            placeholder="Dán JSON (kể cả JSON lỗi, thiếu ngoặc, có chú thích, nháy đơn…)" aria-label="JSON đầu vào" />
        </div>
        <div className="pane">
          <div className="pane-head">
            <h2>Kết quả</h2>
            <span className="grow" />
            {r?.out && r.fixes.length > 0 && <button type="button" className="btn ghost small" onClick={() => setSrc(r.out)}>Thay vào đầu vào</button>}
            <Copy text={r?.out || ''} className="btn small" />
          </div>
          <JsonView text={r?.out || ''} />
        </div>
      </div>

      {r && (
        <div className={'status ' + (r.error ? 'bad' : r.strictError ? 'warn' : 'ok')} role="status">
          {r.error ? <b>Không sửa được: {r.error}</b>
            : !r.strictError ? <b>JSON hợp lệ.</b>
            : <>
                <b>JSON lỗi, đã tự sửa {r.fixes.length} chỗ.</b>{' '}
                <span className="muted">Lỗi gốc: {r.strictError}</span>
                {errAt >= 0 && <> <button type="button" className="linkish" onClick={() => jump(errAt)}>Tới chỗ lỗi ({pos(errAt)})</button></>}
              </>}
        </div>
      )}
      {r?.strictError && r.fixes.length > 0 && (
        <details className="fixes" open={r.fixes.length <= 12}>
          <summary>Những gì đã sửa ({r.fixes.length}) — xem lại trước khi dùng, máy chỉ đoán ý bạn</summary>
          <ol>
            {r.fixes.map((f, i) => (
              <li key={i}><button type="button" className="linkish" onClick={() => jump(f.at)}>{pos(f.at)}</button> {f.msg}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

/** The result, read-only, coloured, with line numbers. Selecting and copying gives the plain text. */
function JsonView({ text }) {
  const html = useMemo(() => highlightJson(text), [text]);
  const lines = useMemo(() => (text ? text.split('\n').length : 0), [text]);
  if (!text) return <div className="code jview empty">JSON đã làm đẹp hiện ở đây</div>;
  return (
    <div className="code jview" role="region" aria-label="JSON kết quả" tabIndex={0}>
      <div className="jview-n" aria-hidden="true">{Array.from({ length: lines }, (_, i) => i + 1).join('\n')}</div>
      <pre className="jview-t" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
