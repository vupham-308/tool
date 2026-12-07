import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readAuth } from '../shared/auth.js';
import { downloadBlob, runTool } from './api.js';
import Icon from './Icon.jsx';
import PagePreview from './PagePreview.jsx';
import ImagePreview from './ImagePreview.jsx';
// pdf-lib (~200 KB) loads only when "Sửa PDF" is opened
const EditPdf = lazy(() => import('./EditPdf.jsx'));
import { ACCEPT, defaults, GROUPS, TOOLS } from './tools.js';

const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const EDIT_TOOL = TOOLS.find((t) => t.local);
const toolFromHash = () => TOOLS.find((t) => t.id === location.hash.slice(1)) || TOOLS[0];

const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

let nextId = 1;

function useSignedIn() {
  const [user, setUser] = useState(() => readAuth()?.user || null);
  useEffect(() => {
    const on = () => setUser(readAuth()?.user || null);
    window.addEventListener('tb-auth', on);
    return () => window.removeEventListener('tb-auth', on);
  }, []);
  return user;
}

function Field({ f, value, onChange }) {
  const id = 'opt-' + f.key;
  if (f.type === 'select') {
    return (
      <div className="opt">
        <label htmlFor={id}>{f.label}</label>
        <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
          {f.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
    );
  }
  if (f.type === 'range') {
    return (
      <div className="opt range">
        <label htmlFor={id}>{f.label}</label>
        <output htmlFor={id}>{value}{f.unit}</output>
        <input id={id} type="range" min={f.min} max={f.max} step={f.step} value={value} onChange={(e) => onChange(Number(e.target.value))}
          style={{ '--fill': `${((value - f.min) / (f.max - f.min)) * 100}%` }} />
        {f.note && <small className="range-note">{f.note(value)}</small>}
      </div>
    );
  }
  if (f.type === 'toggle') {
    return (
      <div className="opt">
        <label className="check toggle"><input type="checkbox" checked={value === 'true'} onChange={(e) => onChange(e.target.checked ? 'true' : 'false')} /> {f.label}</label>
        {f.hint && <small>{f.hint}</small>}
      </div>
    );
  }
  if (f.type === 'segment') {
    // Sliding switch: one button per choice, the highlight slides to the chosen one
    const at = Math.max(0, f.options.findIndex(([v]) => v === value));
    return (
      <fieldset className="opt">
        <legend>{f.label}</legend>
        <div className="seg" role="radiogroup" aria-label={f.label} style={{ '--n': f.options.length, '--at': at }}>
          <span className="seg-pill" aria-hidden="true" />
          {f.options.map(([v, t]) => (
            <label key={v} className={'seg-opt' + (v === value ? ' on' : '')}>
              <input type="radio" name={id} value={v} checked={v === value} onChange={() => onChange(v)} />
              {t}
            </label>
          ))}
        </div>
        {f.options[at][2] && <small>{f.options[at][2]}</small>}
      </fieldset>
    );
  }
  if (f.type === 'checks') {
    const toggle = (v) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
    return (
      <fieldset className="opt">
        <legend>{f.label}</legend>
        <div className="checks">
          {f.options.map(([v, t]) => (
            <label key={v} className="check"><input type="checkbox" checked={value.includes(v)} onChange={() => toggle(v)} /> {t}</label>
          ))}
        </div>
      </fieldset>
    );
  }
  return (
    <div className="opt">
      <label htmlFor={id}>{f.label}</label>
      <input id={id} type={f.type} value={value} placeholder={f.placeholder} autoComplete={f.autocomplete}
        onChange={(e) => onChange(e.target.value)} />
      {f.hint && <small>{f.hint}</small>}
    </div>
  );
}

export default function App() {
  const user = useSignedIn();
  const [tool, setTool] = useState(toolFromHash);
  // Each tool keeps its own files and options: switching tools and back finds them as they were
  const [filesBy, setFilesBy] = useState({});      // tool id -> [{ id, file }]
  const [valuesBy, setValuesBy] = useState({});    // tool id -> option values
  const files = filesBy[tool.id] || [];
  const values = valuesBy[tool.id] || defaults(tool);
  const setFiles = (fn) => setFilesBy((m) => ({ ...m, [tool.id]: typeof fn === 'function' ? fn(m[tool.id] || []) : fn }));
  const setValues = (fn) => setValuesBy((m) => ({ ...m, [tool.id]: typeof fn === 'function' ? fn(m[tool.id] || defaults(tool)) : fn }));
  // "Sửa PDF" stays mounted (hidden) once opened, so its pages and edits survive a switch to another tool
  const [editOpened, setEditOpened] = useState(tool.local);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]);       // [{ id, name, status, meta, blob }]
  const [warn, setWarn] = useState('');
  const workRef = useRef(null);

  const accept = ACCEPT[tool.accept];

  const pick = useCallback((t, scroll) => {
    setTool(t);
    if (t.local) setEditOpened(true);
    setWarn('');
    if (location.hash !== '#' + t.id) history.replaceState(null, '', '#' + t.id);
    if (scroll && window.matchMedia('(max-width: 860px)').matches) {
      requestAnimationFrame(() => workRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  }, []);

  useEffect(() => {
    const on = () => { const t = toolFromHash(); if (t.id !== tool.id) pick(t); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, [tool.id, pick]);

  const addFiles = (list) => {
    const all = [...list];
    const ok = all.filter(accept.test);
    setWarn(ok.length < all.length ? `Đã bỏ qua ${all.length - ok.length} file không phải ${accept.word}.` : '');
    if (ok.length) setFiles((prev) => [...prev, ...ok.map((file) => ({ id: nextId++, file }))]);
  };
  const move = (i, d) => setFiles((prev) => {
    const next = [...prev];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });
  const imageFiles = useMemo(() => files.map((x) => x.file), [filesBy, tool.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickPages = (id, change) => setFiles((prev) => prev.map((x) => {
    if (x.id !== id) return x;
    const s = new Set(x.pages);
    change(s);
    return { ...x, pages: s };
  }));
  const drop = (id) => setFiles((prev) => prev.filter((x) => x.id !== id));

  const missing = useMemo(() => tool.fields.find((f) => f.required && (Array.isArray(values[f.key]) ? !values[f.key].length : !String(values[f.key] ?? '').trim())), [tool, values]);
  const need = tool.together ? tool.min || 1 : 1;
  const ready = !!user && files.length >= need && !missing && !busy;
  const why = !user ? 'Đăng nhập để dùng công cụ PDF.'
    : files.length < need ? (need > 1 ? `Chọn ít nhất ${need} ${accept.word}.` : `Chọn ${accept.word} cần xử lý.`)
      : missing ? `Điền “${missing.label}”.` : '';

  // Live preview drawn over the page thumbnails (watermark); same function while the options do not change
  const paint = useMemo(() => tool.paint?.(values) || undefined, [tool, JSON.stringify(values)]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id, p) => setResults((prev) => prev.map((r) => (r.id === id ? { ...r, ...p } : r)));

  const addLocal = ({ name, blob, pages }) => {
    setResults((prev) => [{ id: nextId++, name, status: 'done', blob, meta: `${EDIT_TOOL.name} · ${pages} trang · ${kb(blob.size)}` }, ...prev]);
  };

  const run = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const t = tool;
    const v = { ...values };
    // Ticked pages (tools with pagePick): only those pages of that file, e.g. pageNumbers=1,3,5
    const pagesOf = (x) => (t.pagePick && x.pages?.size ? { [t.pagePick]: [...x.pages].sort((a, b) => a - b).join(',') } : {});
    const batches = t.together ? [{ files: files.map((x) => x.file), extra: {} }] : files.map((x) => ({ files: [x.file], extra: pagesOf(x) }));
    // Files, ticked pages and options stay as they are (run again with other options, or remove them with ✕)
    setWarn('');
    for (const { files: batch, extra } of batches) {
      const id = nextId++;
      const label = t.together ? `${t.name}: ${batch.length} file` : batch[0].name;
      setResults((prev) => [{ id, name: label, tool: t.name, status: 'busy', meta: t.slow ? 'Đang xử lý, có thể mất vài phút…' : 'Đang xử lý…' }, ...prev]);
      try {
        const r = await runTool(t, batch, v, extra);
        patch(id, { status: 'done', name: r.name, blob: r.blob, meta: `${t.name} · ${kb(r.blob.size)}` });
      } catch (ex) {
        patch(id, { status: 'fail', meta: ex.message });
      }
    }
    setBusy(false);
  };

  return (
    <>
      <tb-topbar current="pdftools" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        <header className="tb-head">
          <div className="tb-tile"><tb-art name="tools" /></div>
          <div>
            <h1>Edit file</h1>
            <p>Sửa trang PDF, nén, nhận dạng chữ, chuyển PDF sang Word, Excel, PowerPoint, ảnh, ebook và ngược lại. File không được lưu lại trên máy chủ.</p>
          </div>
        </header>

        {!user && !tool.local && (
          <p className="notice">Edit file cần đăng nhập (trừ Sửa PDF). Bấm <b>Đăng nhập</b> ở góc trên bên phải.</p>
        )}

        <div className="bench">
          <nav className="picker" aria-label="Chọn công cụ">
            {GROUPS.map((g) => (
              <section key={g}>
                <h2>{g}</h2>
                <ul>
                  {TOOLS.filter((t) => t.group === g).map((t) => (
                    <li key={t.id}>
                      <button type="button" className="pick" aria-current={t.id === tool.id ? 'true' : undefined} onClick={() => pick(t, true)}>
                        <span className="pick-ico"><Icon name={t.icon} size={18} /></span>
                        {t.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </nav>

          {editOpened && (
            <div className="work" ref={tool.local ? workRef : undefined} hidden={!tool.local}>
              <Suspense fallback={<p className="pp-note">Đang tải…</p>}><EditPdf tool={EDIT_TOOL} onDone={addLocal} /></Suspense>
            </div>
          )}
          {!tool.local && (
          <form className="work" ref={workRef} onSubmit={run}>
            <div className="work-head">
              <span className="work-ico"><Icon name={tool.icon} size={22} /></span>
              <div>
                <h2>{tool.name}</h2>
                <p>{tool.desc}</p>
              </div>
            </div>

            <label
              className={'drop' + (over ? ' over' : '')}
              onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={(e) => { e.preventDefault(); if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
              onDrop={(e) => { e.preventDefault(); setOver(false); addFiles(e.dataTransfer.files); }}
            >
              <span className="drop-ico"><Icon name="upload" size={22} /></span>
              <span className="drop-txt">
                <strong>Chọn hoặc kéo thả {accept.word}</strong>
                <span>{tool.together ? 'Chọn nhiều file, sắp lại thứ tự bên dưới.' : 'Chọn nhiều file thì mỗi file xử lý riêng.'}</span>
              </span>
              <input type="file" accept={accept.attr} multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            </label>
            {warn && <p className="warn" role="status">{warn}</p>}

            {files.length > 0 && (
              <ol className="files">
                {files.map((x, i) => (
                  <li key={x.id}>
                    {tool.together && <span className="pos">{i + 1}</span>}
                    <span className="fname">{x.file.name}</span>
                    <span className="fsize">{kb(x.file.size)}</span>
                    {tool.together && files.length > 1 && (
                      <>
                        <button type="button" className="ib" disabled={i === 0} onClick={() => move(i, -1)} aria-label={'Đưa “' + x.file.name + '” lên'}><Icon name="up" size={16} /></button>
                        <button type="button" className="ib" disabled={i === files.length - 1} onClick={() => move(i, 1)} aria-label={'Đưa “' + x.file.name + '” xuống'}><Icon name="down" size={16} /></button>
                      </>
                    )}
                    <button type="button" className="ib" onClick={() => drop(x.id)} aria-label={'Bỏ “' + x.file.name + '”'}><Icon name="x" size={16} /></button>
                    {isPdf(x.file) && (
                      <PagePreview file={x.file} paint={paint}
                        picked={tool.pagePick ? x.pages : undefined}
                        onPick={tool.pagePick ? (n) => pickPages(x.id, (s) => { if (s.has(n)) s.delete(n); else s.add(n); }) : undefined}
                        onPickAll={(list) => pickPages(x.id, (s) => { s.clear(); list.forEach((n) => s.add(n)); })}
                        download={tool.pageDownload ? { format: values.imageFormat, dpi: values.dpi, name: x.file.name.replace(/\.[^.]+$/, '') } : undefined} />
                    )}
                  </li>
                ))}
              </ol>
            )}
            {tool.imagePreview && files.length > 0 && (
              <ImagePreview files={imageFiles} fit={values[tool.imagePreview]} />
            )}

            {tool.fields.length > 0 && (
              <div className="opts">
                {tool.fields.map((f) => (
                  <Field key={tool.id + f.key} f={f} value={values[f.key]} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} />
                ))}
              </div>
            )}

            <div className="go">
              <button className="btn" type="submit" disabled={!ready}>
                {busy ? 'Đang xử lý…' : tool.together || files.length < 2 ? tool.name : `${tool.name} (${files.length} file)`}
              </button>
              {why && <span className="why">{why}</span>}
            </div>
          </form>
          )}
        </div>

        <section className="results" aria-live="polite">
          <h2>Kết quả</h2>
          {results.length === 0 ? (
            <p className="empty">Chưa có file nào. File kết quả nằm ở đây cho tới khi bạn đóng trang.</p>
          ) : (
            <ul className="items">
              {results.map((r) => (
                <li key={r.id} className={'item ' + r.status}>
                  <div className="item-txt">
                    <div className="name">{r.name}</div>
                    <div className="meta">{r.meta}</div>
                  </div>
                  {r.status === 'done' && (
                    <button type="button" className="btn small" onClick={() => downloadBlob(r.blob, r.name)}>
                      <Icon name="download" size={16} /> Tải về
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
    </>
  );
}
