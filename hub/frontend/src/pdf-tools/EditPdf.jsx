import { useCallback, useEffect, useRef, useState } from 'react';
import { degrees, PDFDocument } from 'pdf-lib';
import Icon from './Icon.jsx';
import { openPdf, PageImage, readError } from './PagePreview.jsx';
import { ACCEPT } from './tools.js';

// "Sửa PDF": everything happens in the browser (pdf.js draws the pages, pdf-lib writes the new file),
// the file is never sent to the server. Pages: [{ key, src, n, rot, del }], src = id of an opened file.

let nextSrc = 1;
const base = (name) => name.replace(/\.[^.]+$/, '');
const size = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

/** Delete needs two clicks: the first arms the button (red, "Bấm lần nữa để xoá"), it disarms after 3 s. */
function DelBtn({ label, size, onDelete }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={'pe-act del' + (armed ? ' armed' : '')}
      onClick={() => { if (armed) { setArmed(false); onDelete(); } else setArmed(true); }}
      onBlur={() => setArmed(false)}
      aria-label={armed ? 'Bấm lần nữa để xoá' : label} title={armed ? 'Bấm lần nữa để xoá' : 'Xoá trang'}>
      <Icon name="trash" size={size} />
    </button>
  );
}

/** Button that needs a second click within 3 s (bulk delete). */
function ArmBtn({ onConfirm, armedText, children }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button type="button" className={'btn small danger' + (armed ? ' armed' : '')} onBlur={() => setArmed(false)}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }}>
      <Icon name="trash" size={15} /> {armed ? armedText : children}
    </button>
  );
}

function PageCard({ doc, page, no, picked, picking, onPick, onRotate, onDelete, onZoom }) {
  return (
    <li className={'pe-page' + (picked ? ' picked' : '')}>
      <div className={'pe-frame' + (picking ? ' picking' : '')}>
        <PageImage doc={doc} n={page.n} width={150} rot={page.rot} />
        <label className="pe-tick" title={picked ? 'Bỏ chọn' : 'Chọn trang'}>
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={`Chọn trang ${no}`} />
        </label>
        <button type="button" className="pe-zoom" onClick={onZoom} aria-label={`Xem lớn trang ${no}`}><Icon name="search" size={17} /></button>
        <div className="pe-acts">
          <button type="button" className="pe-act" onClick={onRotate} aria-label={`Xoay trang ${no}`} title="Xoay phải 90°"><Icon name="rotate" size={16} /></button>
          <DelBtn label={`Xoá trang ${no}`} size={16} onDelete={onDelete} />
        </div>
      </div>
      <span className="pp-n">{no}</span>
    </li>
  );
}

function Zoom({ docs, pages, at, onGo, onClose, onRotate, onDelete }) {
  const page = pages[at];
  const ref = useRef(null);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && at > 0) onGo(at - 1);
      else if (e.key === 'ArrowRight' && at < pages.length - 1) onGo(at + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [at, pages.length, onGo, onClose]);
  useEffect(() => { ref.current?.focus(); }, []);
  const strip = useRef(null);
  useEffect(() => {
    strip.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [at]);
  // The page fits the space left between the top bar and the page strip (measured, so no scroll bar)
  const area = useRef(null);
  const [fit, setFit] = useState(null);
  useEffect(() => {
    const el = area.current;
    const ro = new ResizeObserver(() => setFit({ w: Math.min(1000, el.clientWidth), h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div className="pe-lb" role="dialog" aria-modal="true" aria-label={`Trang ${at + 1}`} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="pe-lb-bar">
        <span className="mono">Trang {at + 1} / {pages.length}</span>
        <button type="button" className="pe-act" onClick={() => onRotate(page.key)} aria-label="Xoay trang" title="Xoay phải 90°"><Icon name="rotate" size={18} /></button>
        <DelBtn key={page.key} label="Xoá trang" size={18} onDelete={() => onDelete(page.key)} />
        <button type="button" className="pe-act" ref={ref} onClick={onClose} aria-label="Đóng" title="Đóng (Esc)"><Icon name="x" size={18} /></button>
      </div>
      <button type="button" className="pe-lb-nav prev" disabled={at === 0} onClick={() => onGo(at - 1)} aria-label="Trang trước"><Icon name="left" size={22} /></button>
      <div className="pe-lb-page" ref={area} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
        {fit && <PageImage key={page.key} doc={docs[page.src]} n={page.n} width={fit.w} height={fit.h} rot={page.rot} lazy={false} className="pe-lb-sheet" />}
      </div>
      <button type="button" className="pe-lb-nav next" disabled={at === pages.length - 1} onClick={() => onGo(at + 1)} aria-label="Trang sau"><Icon name="right" size={22} /></button>
      <ol className="pe-strip" ref={strip} aria-label="Các trang">
        {pages.map((p, i) => (
          <li key={p.key}>
            <button type="button" aria-current={i === at ? 'true' : undefined} onClick={() => onGo(i)} aria-label={`Trang ${i + 1}`}>
              <PageImage doc={docs[p.src]} n={p.n} width={56} rot={p.rot} />
              <span>{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

const MIN_W = 130;  // = minmax(130px, 1fr) of .pe-pages in styles.css
const GAP = 14;     // = its column gap

export default function EditPdf({ tool, onDone }) {
  const [srcs, setSrcs] = useState({});      // id -> { file, doc, destroy }
  const [pages, setPages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [over, setOver] = useState(false);
  const [zoom, setZoom] = useState(null);    // index in the visible pages
  const [all, setAll] = useState(false);     // false: only the first row of pages
  const [cols, setCols] = useState(5);
  const grid = useRef(null);
  const [sel, setSel] = useState(() => new Set()); // keys of ticked pages
  const srcRef = useRef(srcs);
  srcRef.current = srcs;

  useEffect(() => () => Object.values(srcRef.current).forEach((s) => s.destroy()), []);

  const add = async (list, append) => {
    const all = [...list];
    const ok = all.filter(ACCEPT.pdf.test);
    const notes = ok.length < all.length ? [`Đã bỏ qua ${all.length - ok.length} file không phải PDF.`] : [];
    if (!ok.length) { setMsg(notes.join(' ')); return; }
    setBusy(true);
    const opened = {};
    const added = [];
    for (const file of ok) {
      try {
        const p = await openPdf(file);
        const id = nextSrc++;
        opened[id] = { file, ...p };
        for (let n = 1; n <= p.doc.numPages; n++) added.push({ key: `${id}-${n}`, src: id, n, rot: 0, del: false });
      } catch (e) {
        notes.push(`${file.name}: ${readError(e)}`);
      }
    }
    if (!append) Object.values(srcRef.current).forEach((s) => s.destroy());
    setSrcs((prev) => ({ ...(append ? prev : {}), ...opened }));
    setPages((prev) => [...(append ? prev : []), ...added]);
    setMsg(notes.join(' '));
    setBusy(false);
  };

  const clear = () => {
    Object.values(srcs).forEach((s) => s.destroy());
    setSrcs({});
    setPages([]);
    setSel(new Set());
    setMsg('');
  };

  const visible = pages.filter((p) => !p.del);
  const deleted = pages.length - visible.length;
  const rotate = useCallback((key) => setPages((ps) => ps.map((p) => (p.key === key ? { ...p, rot: (p.rot + 90) % 360 } : p))), []);
  const remove = (key) => {
    setPages((ps) => ps.map((p) => (p.key === key ? { ...p, del: true } : p)));
    if (zoom != null) {
      const left = visible.length - 1;
      setZoom(left ? Math.min(zoom, left - 1) : null);
    }
  };
  const togglePick = (key) => setSel((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const picked = visible.filter((p) => sel.has(p.key));
  const allPicked = visible.length > 0 && picked.length === visible.length;
  const pickAll = () => setSel(allPicked ? new Set() : new Set(visible.map((p) => p.key)));
  const rotatePicked = () => setPages((ps) => ps.map((p) => (sel.has(p.key) && !p.del ? { ...p, rot: (p.rot + 90) % 360 } : p)));
  const removePicked = () => {
    setPages((ps) => ps.map((p) => (sel.has(p.key) ? { ...p, del: true } : p)));
    setSel(new Set());
  };
  const restore = () => setPages((ps) => ps.map((p) => ({ ...p, del: false })));

  // Writes the given pages (in order, with their rotation) to a new PDF and hands it to the results list
  const build = async (list, suffix) => {
    setBusy(true);
    setMsg('');
    try {
      const out = await PDFDocument.create();
      // Copy each file's pages in one go (shared fonts/images copied once), then add them in the shown order
      const copied = {};
      for (const id of new Set(list.map((p) => p.src))) {
        const src = await PDFDocument.load(await srcs[id].file.arrayBuffer());
        const nums = [...new Set(list.filter((p) => p.src === id).map((p) => p.n))];
        const got = await out.copyPages(src, nums.map((n) => n - 1));
        nums.forEach((n, i) => { copied[`${id}-${n}`] = got[i]; });
      }
      for (const p of list) {
        const pg = copied[p.key];
        pg.setRotation(degrees((pg.getRotation().angle + p.rot) % 360));
        out.addPage(pg);
      }
      const blob = new Blob([await out.save()], { type: 'application/pdf' });
      const first = srcs[list[0].src].file.name;
      onDone({ name: `${base(first)}_${suffix}.pdf`, blob, pages: list.length });
    } catch (e) {
      setMsg(e?.message?.includes('encrypted') ? 'File có mật khẩu: gỡ mật khẩu trước (công cụ Gỡ mật khẩu) rồi sửa.' : 'Không tạo được file PDF mới.');
    }
    setBusy(false);
  };
  // Nothing ticked: save every page. Some ticked: save only those (in their order)
  const toSave = picked.length ? picked : visible;
  const save = () => build(toSave, picked.length && picked.length < visible.length ? 'tach' : 'da_sua');

  const files = Object.values(srcs);
  const loaded = files.length > 0;
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCols(Math.max(1, Math.floor((el.clientWidth + GAP) / (MIN_W + GAP)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [loaded, visible.length > 0]);
  const dropProps = (append) => ({
    onDragEnter: (e) => { e.preventDefault(); setOver(true); },
    onDragOver: (e) => { e.preventDefault(); setOver(true); },
    onDragLeave: (e) => { e.preventDefault(); if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => { e.preventDefault(); setOver(false); add(e.dataTransfer.files, append); },
  });

  const head = (
    <div className="work-head">
      <span className="work-ico"><Icon name={tool.icon} size={22} /></span>
      <div className="pe-head-txt">
        <h2>{tool.name}</h2>
        <p>{tool.desc}</p>
      </div>
      {loaded && (
        <label className="pe-add">
          <Icon name="merge" size={20} />
          <span className="pe-add-txt">Gộp thêm PDF</span>
          <input type="file" accept={ACCEPT.pdf.attr} multiple aria-label="Gộp thêm PDF"
            onChange={(e) => { add(e.target.files, true); e.target.value = ''; }} />
        </label>
      )}
    </div>
  );

  if (!loaded) {
    return (
      <>
        {head}
        <label className={'drop' + (over ? ' over' : '')} {...dropProps(false)}>
          <span className="drop-ico"><Icon name="upload" size={22} /></span>
          <span className="drop-txt">
            <strong>{busy ? 'Đang đọc file…' : 'Chọn hoặc kéo thả file PDF'}</strong>
            <span>Xoá, xoay từng trang, gộp thêm file khác. Làm ngay trên trình duyệt, file không gửi lên máy chủ.</span>
          </span>
          <input type="file" accept={ACCEPT.pdf.attr} onChange={(e) => { add(e.target.files, false); e.target.value = ''; }} />
        </label>
        {msg && <p className="warn" role="status">{msg}</p>}
      </>
    );
  }

  const shown = all ? visible : visible.slice(0, cols);
  return (
    <>
      {head}
      <div className={'pe-bar' + (over ? ' over' : '')} {...dropProps(true)}>
        <div className="pe-files">
          <strong>{files.length === 1 ? files[0].file.name : `${files.length} file`}</strong>
          <span>{visible.length} trang · {size(files.reduce((t, f) => t + f.file.size, 0))}{deleted ? ` · đã xoá ${deleted} trang` : ''}</span>
        </div>
        {deleted > 0 && <button type="button" className="btn ghost small" onClick={restore}>Khôi phục {deleted} trang</button>}
        <button type="button" className="ib" onClick={clear} aria-label="Bỏ file, chọn file khác" title="Bỏ file, chọn file khác"><Icon name="x" size={16} /></button>
      </div>
      {msg && <p className="warn" role="status">{msg}</p>}

      {picked.length > 0 && (
        <div className="pe-sel">
          <label className="check">
            <input type="checkbox" checked={allPicked} ref={(el) => { if (el) el.indeterminate = !allPicked; }} onChange={pickAll} />
            Chọn tất cả
          </label>
          <span className="pe-sel-n">Đã chọn {picked.length} / {visible.length} trang</span>
          <div className="pe-sel-acts">
            <button type="button" className="btn ghost small" onClick={rotatePicked}><Icon name="rotate" size={15} /> Xoay</button>
            <ArmBtn onConfirm={removePicked} armedText={`Bấm lần nữa để xoá ${picked.length} trang`}>Xoá {picked.length} trang</ArmBtn>
            <button type="button" className="ib" onClick={() => setSel(new Set())} aria-label="Bỏ chọn" title="Bỏ chọn"><Icon name="x" size={16} /></button>
          </div>
        </div>
      )}

      {visible.length ? (
        <div>
        <ol className="pe-pages" ref={grid}>
          {shown.map((p, i) => (
            <PageCard key={p.key} doc={srcs[p.src].doc} page={p} no={i + 1}
              picked={sel.has(p.key)} picking={picked.length > 0} onPick={() => togglePick(p.key)}
              onRotate={() => rotate(p.key)} onDelete={() => remove(p.key)} onZoom={() => setZoom(i)} />
          ))}
        </ol>
        {visible.length > cols && (
          <button type="button" className="pp-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
            {all ? 'Thu gọn' : `Xem tất cả ${visible.length} trang`}
          </button>
        )}
        </div>
      ) : <p className="empty">Đã xoá hết trang. Bấm “Khôi phục” để lấy lại.</p>}

      <div className="go">
        <button className="btn" type="button" disabled={busy || !visible.length} onClick={save}>
          {busy ? 'Đang tạo file…' : `Lưu ${toSave.length} trang`}
        </button>
        <span className="why">
          {picked.length && !allPicked ? 'Chỉ lưu các trang đã chọn thành file mới.' : 'Lưu mọi trang thành file mới.'} File nằm ở phần Kết quả bên dưới.
        </span>
      </div>

      {zoom != null && visible[zoom] && (
        <Zoom docs={Object.fromEntries(Object.entries(srcs).map(([k, v]) => [k, v.doc]))} pages={visible} at={zoom}
          onGo={setZoom} onClose={() => setZoom(null)} onRotate={rotate} onDelete={remove} />
      )}
    </>
  );
}
