import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { readAuth } from '../shared/auth.js';
import { downloadBlob, getJob, openMyFiles, runTool, startJob } from './api.js';
import { BackgroundBox, fmtKeep, SaveToMyFiles, useBackground, useMyFiles } from './MyFiles.jsx';
import Field from './Fields.jsx';
import Icon from './Icon.jsx';
import PagePreview, { canView, ResultViewer } from './PagePreview.jsx';
import ImagePreview from './ImagePreview.jsx';
// pdf-lib (~200 KB) loads only when "Sửa PDF" is opened
const EditPdf = lazy(() => import('./EditPdf.jsx'));
const RedactBox = lazy(() => import('./RedactBox.jsx'));
import { ACCEPT, defaults, GROUP_ICON, GROUPS, TOOLS } from './tools.js';

const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const EDIT_TOOL = TOOLS.find((t) => t.editor);
const REDACT_TOOL = TOOLS.find((t) => t.custom === 'redact');
const base = (name) => name.replace(/\.[^.]+$/, '');
// pdf-lib layout ops (tools with `run`), loaded when first used
const localOps = () => import('./pdfOps.js');
const toolFromHash = () => TOOLS.find((t) => t.id === location.hash.slice(1)) || TOOLS[0];

/** A background job as shown in the results: status + text. */
function jobView(j, keep) {
  if (j.status === 'DONE') return { status: 'saved', meta: `${j.tool} · đã lưu vào File của tôi, tự xoá sau ${fmtKeep(keep)}` };
  if (j.status === 'FAILED') return { status: 'fail', meta: `${j.tool} · ${j.error || 'Không xử lý được.'}` };
  if (j.status === 'RUNNING') return { status: 'job', meta: `${j.tool} · đang xử lý trên máy chủ… Có thể đóng tab, xong sẽ nằm trong File của tôi.` };
  return { status: 'job', meta: `${j.tool} · đang chờ${j.waiting ? ` (${j.waiting} việc phía trước)` : ''}… Có thể đóng tab.` };
}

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

export default function App() {
  const user = useSignedIn();
  // Verified accounts: "File của tôi" (background jobs of server tools, saving results)
  const my = useMyFiles(user);
  const bg = useBackground();
  const [tool, setTool] = useState(toolFromHash);
  // Each tool keeps its own files and options: switching tools and back finds them as they were
  const [filesBy, setFilesBy] = useState({});      // tool id -> [{ id, file }]
  const [valuesBy, setValuesBy] = useState({});    // tool id -> option values
  const files = filesBy[tool.id] || [];
  const values = valuesBy[tool.id] || defaults(tool);
  const setFiles = (fn) => setFilesBy((m) => ({ ...m, [tool.id]: typeof fn === 'function' ? fn(m[tool.id] || []) : fn }));
  const setValues = (fn) => setValuesBy((m) => ({ ...m, [tool.id]: typeof fn === 'function' ? fn(m[tool.id] || defaults(tool)) : fn }));
  // "Sửa PDF" stays mounted (hidden) once opened, so its pages and edits survive a switch to another tool
  const [editOpened, setEditOpened] = useState(!!tool.editor);
  const [redactOpened, setRedactOpened] = useState(tool.custom === 'redact');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState([]);       // [{ id, name, status, meta, blob }]
  const [viewing, setViewing] = useState(null);     // the result shown in "Xem trước"
  const closeViewer = useCallback(() => setViewing(null), []);
  const [warn, setWarn] = useState('');
  // Groups the user opened in the tool list (the group of the open tool is always open); kept for the next visit
  const [shown, setShown] = useState(() => {
    try { return JSON.parse(localStorage.getItem('pdf-tools.groups')) || []; } catch { return []; }
  });
  const toggleGroup = (g) => setShown((prev) => {
    const next = prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g];
    try { localStorage.setItem('pdf-tools.groups', JSON.stringify(next)); } catch { /* private mode */ }
    return next;
  });
  const workRef = useRef(null);

  const accept = ACCEPT[tool.accept];

  const pick = useCallback((t, scroll) => {
    setTool(t);
    if (t.editor) setEditOpened(true);
    if (t.custom === 'redact') setRedactOpened(true);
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

  // Fields shown for the current options (`when`); a hidden field is not sent either
  const shownFields = tool.fields.filter((f) => !f.when || f.when(values));
  const empty = (v) => (v instanceof Blob ? false : Array.isArray(v) ? !v.length : !String(v ?? '').trim());
  const missing = useMemo(() => {
    const f = shownFields.find((x) => x.required && empty(values[x.key]));
    if (f) return f.label;
    return tool.check?.(values) || null; // tool's own rule, returns what is missing
  }, [tool, values]); // eslint-disable-line react-hooks/exhaustive-deps
  const need = tool.together ? tool.min || 1 : 1;
  const tooMany = tool.max && files.length > tool.max;
  // Server tool run in the background: the result goes to "File của tôi" (the tab may be closed)
  const inBg = !!(my?.jobs && bg.on && !tool.run);
  const sizeOf = (list) => list.reduce((a, x) => a + x.file.size, 0);
  const tooBig = inBg && my.maxInput && (tool.together ? sizeOf(files) : Math.max(0, ...files.map((x) => x.file.size))) > my.maxInput
    ? `Chạy nền nhận tối đa ${kb(my.maxInput)} mỗi lần gửi.` : '';
  const ready = (!!user || !!tool.run) && files.length >= need && !tooMany && !missing && !busy && !tooBig && !(inBg && !bg.keep);
  const why = !user && !tool.run ? 'Đăng nhập để dùng công cụ này.'
    : files.length < need ? (need > 1 ? `Chọn ${tool.max === need ? '' : 'ít nhất '}${need} ${accept.word}.` : `Chọn ${accept.word} cần xử lý.`)
      : tooMany ? `Chỉ dùng ${tool.max} file: bỏ bớt file thừa.`
        : missing ? `Còn thiếu: ${missing}.` : '';

  // Ticked pages (tools with pagePick): only those pages of that file, e.g. pageNumbers=1,3,5
  const pagesOf = (t, x) => (t.pagePick && x.pages?.size ? { [t.pagePick]: [...x.pages].sort((a, b) => a - b).join(',') } : {});
  // One request per file, or one for all (together)
  const batchesOf = (t, list) => (t.together ? [{ files: list.map((x) => x.file), extra: {} }] : list.map((x) => ({ files: [x.file], extra: pagesOf(t, x) })));
  // Tools with prefill(file): options read from the first file (e.g. its title and author), when it changes
  const firstFile = files[0]?.file;
  useEffect(() => {
    if (!tool.prefill || !firstFile) return undefined;
    let gone = false;
    tool.prefill(firstFile).then((patch) => { if (!gone && patch) setValues((p) => ({ ...p, ...patch })); }).catch(() => {});
    return () => { gone = true; };
  }, [tool.id, firstFile]); // eslint-disable-line react-hooks/exhaustive-deps

  // Layout tools (`run`): the result of the first batch, made again in the browser while the options change
  const [outPrev, setOutPrev] = useState(null); // { file, err }
  const prevKey = tool.run && files.length >= need && !tooMany ? JSON.stringify([tool.id, files.map((x) => [x.id, [...(x.pages || [])]]), values]) : '';
  useEffect(() => {
    setOutPrev(null);
    if (!prevKey) return undefined;
    let gone = false;
    const t = setTimeout(async () => {
      const [b] = batchesOf(tool, files);
      try {
        const blob = await (await localOps()).runLocal(tool.run, b.files, values, b.extra);
        if (!gone) setOutPrev({ file: new File([blob], 'xem-truoc.pdf', { type: 'application/pdf' }) });
      } catch (e) {
        if (!gone) setOutPrev({ err: e.message || 'Không tạo được bản xem trước.' });
      }
    }, 350);
    return () => { gone = true; clearTimeout(t); };
  }, [prevKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Live preview drawn over the page thumbnails (watermark); same function while the options do not change
  const paint = useMemo(() => tool.paint?.(values) || undefined, [tool, JSON.stringify(values)]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id, p) => setResults((prev) => prev.map((r) => (r.id === id ? { ...r, ...p } : r)));

  // Background jobs: asked for every few seconds until they end
  const waitingJobs = results.filter((r) => r.status === 'job').map((r) => r.id).join(',');
  useEffect(() => {
    if (!waitingJobs) return undefined;
    let gone = false;
    const tick = async () => {
      for (const r of results.filter((x) => x.status === 'job')) {
        try {
          const j = await getJob(r.job);
          if (!gone) patch(r.id, jobView(j, r.keep));
        } catch { /* offline: next time */ }
      }
    };
    const t = setInterval(tick, 4000);
    return () => { gone = true; clearInterval(t); };
  }, [waitingJobs]); // eslint-disable-line react-hooks/exhaustive-deps

  // Running on the server without a background job: the result only reaches this tab, so warn before closing it
  useEffect(() => {
    if (!busy || inBg) return undefined;
    const onLeave = (e) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', onLeave);
    return () => window.removeEventListener('beforeunload', onLeave);
  }, [busy, inBg]);

  const addLocal = ({ name, blob, pages, meta }) => {
    setResults((prev) => [{ id: nextId++, name, status: 'done', blob, meta: meta || `${EDIT_TOOL.name} · ${pages} trang · ${kb(blob.size)}` }, ...prev]);
  };

  const run = async (e) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    const t = tool;
    const v = { ...values };
    const batches = batchesOf(t, files);
    // Files, ticked pages and options stay as they are (run again with other options, or remove them with ✕)
    setWarn('');
    const keep = bg.keep;
    for (const { files: batch, extra } of batches) {
      const id = nextId++;
      const label = t.together ? `${t.name}: ${batch.length} file` : batch[0].name;
      setResults((prev) => [{ id, name: label, tool: t.name, status: 'busy', meta: inBg ? 'Đang gửi lên máy chủ…' : t.slow ? 'Đang xử lý, có thể mất vài phút…' : 'Đang xử lý…' }, ...prev]);
      try {
        if (inBg) {
          const job = await startJob(t, batch, v, extra, keep);
          patch(id, { status: 'job', job: job.id, keep, ...jobView(job, keep) });
        } else if (t.run) {
          const blob = await (await localOps()).runLocal(t.run, batch, v, extra);
          patch(id, { status: 'done', name: `${base(batch[0].name)}_${t.suffix}.pdf`, blob, meta: `${t.name} · làm trên trình duyệt · ${kb(blob.size)}` });
        } else {
          const r = await runTool(t, batch, v, extra);
          patch(id, { status: 'done', name: r.name, blob: r.blob, meta: `${t.name} · ${kb(r.blob.size)}` });
        }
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

        {!user && !tool.editor && !tool.custom && !tool.run && (
          <p className="notice">Công cụ này cần đăng nhập (Sửa PDF và nhóm Trang và bố cục thì không). Bấm <b>Đăng nhập</b> ở góc trên bên phải.</p>
        )}

        <div className="bench">
          <nav className="picker" aria-label="Chọn công cụ">
            {GROUPS.map((g) => {
              const list = TOOLS.filter((t) => t.group === g);
              const here = tool.group === g;
              const open = here || shown.includes(g);
              return (
              <section key={g} className={open ? undefined : 'shut'}>
                <h2>
                  <button type="button" className="grp" aria-expanded={open} disabled={here}
                    title={here ? 'Nhóm của công cụ đang mở' : undefined} onClick={() => toggleGroup(g)}>
                    <span className="grp-ico"><Icon name={GROUP_ICON[g] || 'edit'} size={15} /></span>
                    <span className="grp-name">{g}</span>
                    {!open && <span className="grp-n">{list.length}</span>}
                    <span className="grp-chev"><Icon name="down" size={14} /></span>
                  </button>
                </h2>
                <div className="grp-body"><ul>
                  {list.map((t) => (
                    <li key={t.id}>
                      <button type="button" className="pick" aria-current={t.id === tool.id ? 'true' : undefined} onClick={() => pick(t, true)}>
                        <span className="pick-ico"><Icon name={t.icon} size={18} /></span>
                        {t.name}
                      </button>
                    </li>
                  ))}
                </ul></div>
              </section>
              );
            })}
          </nav>

          {editOpened && (
            <div className="work" ref={tool.editor ? workRef : undefined} hidden={!tool.editor}>
              <Suspense fallback={<p className="pp-note">Đang tải…</p>}><EditPdf tool={EDIT_TOOL} onDone={addLocal} /></Suspense>
            </div>
          )}
          {redactOpened && (
            <div className="work" ref={tool.custom === 'redact' ? workRef : undefined} hidden={tool.custom !== 'redact'}>
              <Suspense fallback={<p className="pp-note">Đang tải…</p>}><RedactBox tool={REDACT_TOOL} onDone={addLocal} /></Suspense>
            </div>
          )}
          {!tool.editor && !tool.custom && (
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

            {files.length > 0 && paint && !tool.run && (
              <p className="prev-note"><Icon name="eye" size={14} /> Ảnh các trang đang hiện kết quả xem trước, làm ngay trên trình duyệt. File thật do máy chủ làm có thể lệch chút ít.</p>
            )}
            {files.length > 0 && (
              <ol className="files">
                {files.map((x, i) => (
                  <li key={x.id}>
                    {tool.together && <span className="pos">{i + 1}</span>}
                    {tool.roles?.[i] && <span className="role">{tool.roles[i]}</span>}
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

            {shownFields.length > 0 && (
              <div className="opts">
                {shownFields.map((f) => (
                  <Field key={tool.id + f.key} f={f} value={values[f.key]} files={imageFiles} values={values} onChange={(v) => setValues((p) => ({ ...p, [f.key]: v }))} />
                ))}
              </div>
            )}

            {tool.run && (outPrev?.file || outPrev?.err) && (
              <div className="outprev">
                <div className="ip-head">Xem trước kết quả{tool.together ? '' : files.length > 1 ? ` · ${files[0].file.name}` : ''}</div>
                {outPrev.err ? <p className="warn">{outPrev.err}</p> : <PagePreview file={outPrev.file} />}
              </div>
            )}

            {my?.jobs && !tool.run && <BackgroundBox bg={bg} cfg={my} tooBig={tooBig} />}
            {user && !my?.jobs && !tool.run && (
              <p className="muted small">
                Công cụ này chạy trên máy chủ: giữ tab mở đến khi xong, rồi tải kết quả về hoặc bấm “Lưu vào File của tôi”.
                Chạy ngầm (đóng tab vẫn chạy) chỉ dành cho tài khoản đã xác minh.
              </p>
            )}

            <div className="go">
              <button className="btn" type="submit" disabled={!ready}>
                {busy ? (inBg ? 'Đang gửi…' : 'Đang xử lý…') : (tool.together || files.length < 2 ? tool.name : `${tool.name} (${files.length} file)`) + (inBg ? ' · chạy nền' : '')}
              </button>
              {why && <span className="why">{why}</span>}
            </div>
          </form>
          )}
        </div>

        <section className="results" aria-live="polite">
          <h2>Kết quả</h2>
          <p className="results-note">
            <Icon name="shield" size={15} />
            <span>{my?.save
              ? 'Kết quả sẽ mất khi bạn đóng tab: tải về hoặc lưu vào File của tôi những file cần giữ. File chỉ được gửi lên máy chủ riêng của trang này để xử lý, chỉ được giữ lại khi bạn chọn lưu vào File của tôi (tự xoá khi hết hạn), không chuyển cho bên thứ ba nào.'
              : 'Kết quả sẽ mất khi bạn đóng tab, hãy tải về những file cần giữ. File chỉ được gửi lên máy chủ riêng của trang này để xử lý, không được lưu lại và không chuyển cho bên thứ ba nào.'}</span>
          </p>
          {results.length === 0 ? (
            <p className="empty">Chưa có file nào.</p>
          ) : (
            <ul className="items">
              {results.map((r) => (
                <li key={r.id} className={'item ' + r.status}>
                  <div className="item-txt">
                    <div className="name">{r.name}</div>
                    <div className="meta">{r.meta}</div>
                  </div>
                  {r.status === 'done' && (
                    <div className="item-acts">
                      {canView(r.name) && (
                        <button type="button" className="btn small ghost icon-only" onClick={() => setViewing(r)}
                          aria-label={`Xem trước ${r.name}`} title="Xem trước">
                          <Icon name="eye" size={17} />
                        </button>
                      )}
                      {my?.save && <SaveToMyFiles blob={r.blob} name={r.name} cfg={my} />}
                      <button type="button" className="btn small" onClick={() => downloadBlob(r.blob, r.name)}>
                        <Icon name="download" size={16} /> Tải về
                      </button>
                    </div>
                  )}
                  {r.status === 'saved' && (
                    <div className="item-acts">
                      <button type="button" className="btn small" onClick={openMyFiles}>
                        <Icon name="folder" size={16} /> Mở File của tôi
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
        {viewing && <ResultViewer blob={viewing.blob} name={viewing.name} onClose={closeViewer} />}
      </main>
    </>
  );
}
