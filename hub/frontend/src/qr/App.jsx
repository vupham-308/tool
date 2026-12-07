import { useCallback, useEffect, useMemo, useState } from 'react';
import Bulk from './Bulk.jsx';
import Form, { Icon } from './Form.jsx';
import { initialOf, KINDS } from './kinds.js';
import Preview from './Preview.jsx';
import { DEFAULT_STYLE } from './render.js';
import StylePanel from './StylePanel.jsx';

const BULK = { id: 'bulk', name: 'Tạo hàng loạt', icon: 'grid' };
const ALL = [...KINDS, BULK];
const STYLE_KEY = 'qr.style';
const HISTORY_KEY = 'qr.history';
const MAX_HISTORY = 30;

const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };
const fromHash = () => ALL.find((k) => k.id === location.hash.slice(1)) || KINDS[0];
const ago = (t) => {
  const s = (Date.now() - t) / 1000;
  return s < 60 ? 'vừa xong' : s < 3600 ? Math.floor(s / 60) + ' phút trước' : s < 86400 ? Math.floor(s / 3600) + ' giờ trước' : new Date(t).toLocaleDateString('vi-VN');
};

export default function App() {
  const [kind, setKind] = useState(fromHash);
  const [valuesBy, setValuesBy] = useState({});
  const [style, setStyleState] = useState(() => ({ ...DEFAULT_STYLE, ...load(STYLE_KEY, {}) }));
  const [recent, setRecent] = useState(() => load(HISTORY_KEY, []));

  const values = kind.fields ? valuesBy[kind.id] || initialOf(kind) : null;
  const setValues = (v) => setValuesBy((m) => ({ ...m, [kind.id]: v }));
  const setStyle = (s) => {
    setStyleState(s);
    // The logo can be large: kept only for this visit
    save(STYLE_KEY, { ...s, logo: '' });
  };

  const pick = useCallback((k) => {
    setKind(k);
    if (location.hash !== '#' + k.id) history.replaceState(null, '', '#' + k.id);
  }, []);
  useEffect(() => {
    const on = () => pick(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [pick]);

  const payload = useMemo(() => (values ? kind.build(values) : ''), [kind, values]);
  const problem = values ? kind.problem(values) : '';
  const hint = values && kind.hint ? kind.hint(values) : '';
  const autoCaption = values && kind.caption ? kind.caption(values) : '';
  const shown = useMemo(() => ({ ...style, label: style.label || autoCaption }), [style, autoCaption]);

  // Remembered when the code is actually used (downloaded, copied, printed)
  const remember = () => {
    const title = kind.file(values).replace(/-/g, ' ');
    const next = [{ id: Date.now(), kind: kind.id, values, title, time: Date.now() },
      ...recent.filter((h) => !(h.kind === kind.id && JSON.stringify(h.values) === JSON.stringify(values)))].slice(0, MAX_HISTORY);
    setRecent(next);
    save(HISTORY_KEY, next);
  };
  const restore = (h) => {
    const k = KINDS.find((x) => x.id === h.kind);
    if (!k) return;
    setValuesBy((m) => ({ ...m, [k.id]: { ...initialOf(k), ...h.values } }));
    pick(k);
  };
  const forget = (id) => {
    const next = id ? recent.filter((h) => h.id !== id) : [];
    setRecent(next);
    save(HISTORY_KEY, next);
  };

  return (
    <>
      <tb-topbar current="qr" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        <header className="tb-head">
          <div className="tb-tile"><tb-art name="qr" /></div>
          <div>
            <h1>Tạo QR</h1>
            <p>Mã QR tĩnh: nội dung nằm ngay trong mã, quét được mãi, không qua link trung gian, không theo dõi. Tạo ngay trên máy bạn.</p>
          </div>
        </header>

        <div className="bench">
          <nav className="picker" aria-label="Loại mã">
            <ul>
              {ALL.map((k) => (
                <li key={k.id}>
                  {k === BULK && <hr />}
                  <button type="button" className="pick" aria-current={k.id === kind.id ? 'page' : undefined} onClick={() => pick(k)}>
                    <span className="pick-ico"><Icon name={k.icon} /></span>{k.name}
                  </button>
                </li>
              ))}
            </ul>
            {recent.length > 0 && (
              <section className="history">
                <h2><Icon name="clock" size={15} /> Gần đây <button type="button" className="linkish" onClick={() => forget()}>xoá hết</button></h2>
                <ul>
                  {recent.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="hist" onClick={() => restore(h)}>
                        <b>{h.title || KINDS.find((x) => x.id === h.kind)?.name}</b>
                        <small>{KINDS.find((x) => x.id === h.kind)?.name} · {ago(h.time)}</small>
                      </button>
                      <button type="button" className="x" aria-label="Xoá khỏi danh sách" onClick={() => forget(h.id)}>×</button>
                    </li>
                  ))}
                </ul>
                <p className="note">Lưu trên trình duyệt này (kể cả mật khẩu Wi-Fi).</p>
              </section>
            )}
          </nav>

          {kind === BULK ? (
            <div className="work wide">
              <div className="work-head"><span className="work-ico"><Icon name="grid" size={22} /></span><div><h2>Tạo hàng loạt</h2><p>Nhiều mã cùng lúc, tải về một file ZIP.</p></div></div>
              <Bulk style={style} />
              <StylePanel style={style} set={setStyle} />
            </div>
          ) : (
            <>
              <div className="work">
                <div className="work-head"><span className="work-ico"><Icon name={kind.icon} size={22} /></span><h2>{kind.name}</h2></div>
                <Form kind={kind} values={values} set={setValues} />
                {hint && <p className="note warn">{hint}</p>}
                <StylePanel style={style} set={setStyle} autoCaption={autoCaption} />
              </div>
              <Preview payload={payload} problem={problem} style={shown} fileBase={kind.file(values)} onUsed={remember} />
            </>
          )}
        </div>
      </main>
    </>
  );
}
