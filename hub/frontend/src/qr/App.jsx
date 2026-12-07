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

const load = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full or blocked */ } };
const fromHash = () => ALL.find((k) => k.id === location.hash.slice(1)) || KINDS[0];
// The old "Gần đây" list is gone: drop what it saved (it could hold Wi-Fi passwords)
try { localStorage.removeItem('qr.history'); } catch { /* blocked */ }

export default function App() {
  const [kind, setKind] = useState(fromHash);
  const [valuesBy, setValuesBy] = useState({});
  const [style, setStyleState] = useState(() => ({ ...DEFAULT_STYLE, ...load(STYLE_KEY, {}) }));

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
              <Preview payload={payload} problem={problem} style={shown} fileBase={kind.file(values)} />
            </>
          )}
        </div>
      </main>
    </>
  );
}
