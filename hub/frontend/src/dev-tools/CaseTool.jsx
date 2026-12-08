import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import { cleanSpaces, CONVERSIONS, textStats } from './textCase.js';

const STORE = 'dev-tools.case';
const PREVIEW = 3000; // characters shown per card; Copy always takes the whole result
const GROUPS = [
  { id: 'text', name: 'Văn bản' },
  { id: 'code', name: 'Lập trình', note: 'tự bỏ dấu, đổi từng dòng' },
];

export default function CaseTool() {
  const [src, setSrc] = useState(() => { try { return localStorage.getItem(STORE) ?? ''; } catch { return ''; } });
  const [keepUpper, setKeepUpper] = useState(false);
  const [clean, setClean] = useState(false);
  const text = useDeferredValue(src);

  useEffect(() => {
    const t = setTimeout(() => { try { if (src.length < 500_000) localStorage.setItem(STORE, src); } catch { /* full */ } }, 400);
    return () => clearTimeout(t);
  }, [src]);

  const results = useMemo(() => {
    if (!text.trim()) return null;
    const base = clean ? cleanSpaces(text) : text;
    return Object.fromEntries(CONVERSIONS.map((c) => [c.id, c.run(base, { keepUpper })]));
  }, [text, keepUpper, clean]);
  const stats = useMemo(() => textStats(text), [text]);

  return (
    <div className="case">
      <div className="toolbar">
        <label className="check"><input type="checkbox" checked={keepUpper} onChange={(e) => setKeepUpper(e.target.checked)} /> Giữ nguyên chữ đã viết hoa</label>
        <label className="check"><input type="checkbox" checked={clean} onChange={(e) => setClean(e.target.checked)} /> Dọn khoảng trắng</label>
        <span className="grow" />
        {src && <button type="button" className="btn ghost small" onClick={() => setSrc('')}>Xoá</button>}
      </div>

      <div className="case-split">
        <div className="pane">
          <div className="pane-head">
            <h2>Đầu vào</h2>
            {src && <span className="muted small">{stats.chars.toLocaleString('vi')} ký tự · {stats.words.toLocaleString('vi')} từ · {stats.lines.toLocaleString('vi')} dòng</span>}
          </div>
          <textarea className="code prose" spellCheck={false} value={src} onChange={(e) => setSrc(e.target.value)}
            placeholder="Dán đoạn văn bản cần đổi chữ hoa / thường" aria-label="Văn bản đầu vào" />
          {keepUpper && <p className="muted small">Viết hoa đầu câu và Viết Hoa Mỗi Từ sẽ không hạ chữ hoa sẵn có xuống thường (giữ tên riêng, chữ viết tắt).</p>}
        </div>

        <div className="case-out">
          {GROUPS.map((g) => (
            <section key={g.id} className="case-group" aria-label={g.name}>
              <h2>{g.name}{g.note && <span className="muted"> · {g.note}</span>}</h2>
              <div className="case-grid">
                {CONVERSIONS.filter((c) => c.group === g.id).map((c) => {
                  const out = results?.[c.id] ?? '';
                  return (
                    <div key={c.id} className="case-card">
                      <div className="pane-head">
                        <b>{c.name}</b><span className="grow" />
                        {out && out !== src && <button type="button" className="btn ghost small" title="Thay vào đầu vào" onClick={() => setSrc(out)}>Thay</button>}
                        <Copy text={out} />
                      </div>
                      <pre className="code out">{out ? (out.length > PREVIEW ? out.slice(0, PREVIEW) + '…' : out) : <span className="muted">—</span>}</pre>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
