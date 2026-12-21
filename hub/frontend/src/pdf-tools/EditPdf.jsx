import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { degrees, PDFDocument } from 'pdf-lib';
import Icon from './Icon.jsx';
import { openPdf, PageImage, PageViewer, readError } from './PagePreview.jsx';
import { toPageRect } from './pdfOps.js';
import { ACCEPT } from './tools.js';
import { parsePageSelection } from './pageSelection.js';

// "Sửa PDF": everything happens in the browser (pdf.js draws the pages, pdf-lib writes the new file),
// the file is never sent to the server. Pages: [{ key, src, n, rot, del, crop }], src = id of an opened file,
// crop = part kept, fractions of the page as shown (with rot) from its bottom-left corner { x0, y0, x1, y1 }.

let nextSrc = 1;
const base = (name) => name.replace(/\.[^.]+$/, '');
/** [1,2,3,5,7,8] -> "1–3, 5, 7–8" */
function ranges(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(j > i ? `${nums[i]}–${nums[j]}` : String(nums[i]));
    i = j;
  }
  return out.join(', ');
}
/** The crop box after the page is turned 90° clockwise. */
const turnCrop = (c) => c && { x0: c.y0, x1: c.y1, y0: 1 - c.x1, y1: 1 - c.x0 };
/** Shade outside the crop box on a page image (same function for the same box: no redraw loop). */
const painted = new WeakMap();
const cropPaint = (c) => {
  if (!c) return undefined;
  if (!painted.has(c)) {
    painted.set(c, (ctx, k, w, h) => {
      const W = w * k;
      const H = h * k;
      ctx.fillStyle = 'rgba(20, 22, 35, .62)';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(c.x0 * W, (1 - c.y1) * H, (c.x1 - c.x0) * W, (c.y1 - c.y0) * H);
      ctx.fill('evenodd');
    });
  }
  return painted.get(c);
};
const slug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^\w]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'chuong';

/** Whether a page looks blank: no text, and (drawn small) almost only white pixels. */
async function looksBlank(doc, n) {
  const page = await doc.getPage(n);
  const text = await page.getTextContent();
  if (text.items.some((it) => it.str?.trim())) return false;
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: 160 / vp1.width });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const px = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let ink = 0;
  for (let i = 0; i < px.length; i += 4) if (Math.min(px[i], px[i + 1], px[i + 2]) < 225) ink++;
  canvas.width = canvas.height = 0;
  return ink / (px.length / 4) < 0.003;
}

/** Top-level chapters of a pdf.js document: [{ title, n }] (n = 1-based page), in page order. */
async function chapters(doc) {
  const out = [];
  for (const it of (await doc.getOutline()) || []) {
    try {
      const dest = typeof it.dest === 'string' ? await doc.getDestination(it.dest) : it.dest;
      const ref = dest?.[0];
      const n = Number.isInteger(ref) ? ref + 1 : ref ? (await doc.getPageIndex(ref)) + 1 : 0;
      if (n) out.push({ title: it.title || '', n });
    } catch { /* bookmark without a page */ }
  }
  return out.sort((a, b) => a.n - b.n);
}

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
        <PageImage doc={doc} n={page.n} width={150} rot={page.rot} paint={cropPaint(page.crop)} />
        {page.crop && <span className="pe-crop-tag" title="Đã cắt lề"><Icon name="crop" size={13} /></span>}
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

const MIN_W = 130;  // = minmax(130px, 1fr) of .pe-pages in styles.css
const GAP = 14;     // = its column gap

export default function EditPdf({ tool, onDone }) {
  const [srcs, setSrcs] = useState({});      // id -> { file, doc, destroy }
  const [pages, setPages] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [over, setOver] = useState(false);
  const [zoom, setZoom] = useState(null);    // index in the pages of the big view
  const [zoomPicked, setZoomPicked] = useState(false); // big view shows only the ticked pages
  const [cropping, setCropping] = useState(false);     // big view: drag to crop
  const [menu, setMenu] = useState(null);    // open popup: 'split'
  const [split, setSplit] = useState({ mode: 'count', n: 1, mb: 5 });
  const [all, setAll] = useState(false);     // false: only the first row of pages
  const [cols, setCols] = useState(5);
  const grid = useRef(null);
  const [sel, setSel] = useState(() => new Set()); // keys of ticked pages
  const [pageInput, setPageInput] = useState('');
  const [pageError, setPageError] = useState('');
  const pageInputId = useId();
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
    setPageInput('');
    setPageError('');
    setMsg('');
  };

  const visible = pages.filter((p) => !p.del);
  const deleted = pages.length - visible.length;
  const turn = (p) => ({ ...p, rot: (p.rot + 90) % 360, crop: turnCrop(p.crop) });
  const rotate = useCallback((key) => setPages((ps) => ps.map((p) => (p.key === key ? turn(p) : p))), []);
  const remove = (key) => setPages((ps) => ps.map((p) => (p.key === key ? { ...p, del: true } : p)));
  const setCrop = (keys, crop) => setPages((ps) => ps.map((p) => (keys.includes(p.key) ? { ...p, crop } : p)));
  const togglePick = (key) => setSel((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const picked = visible.filter((p) => sel.has(p.key));
  const allPicked = visible.length > 0 && picked.length === visible.length;
  const pickAll = () => setSel(allPicked ? new Set() : new Set(visible.map((p) => p.key)));
  const pickPages = (e) => {
    e.preventDefault();
    try {
      const nums = parsePageSelection(pageInput, visible.length);
      setSel(new Set(nums.map((n) => visible[n - 1].key)));
      setPageError('');
    } catch (error) {
      setPageError(error.message);
    }
  };
  const rotatePicked = () => setPages((ps) => ps.map((p) => (sel.has(p.key) && !p.del ? turn(p) : p)));
  // Page numbers (as shown) of the ticked pages, e.g. "1–3, 7"
  const pickedNos = visible.map((p, i) => (sel.has(p.key) ? i + 1 : 0)).filter(Boolean);
  const noOf = (key) => visible.findIndex((p) => p.key === key) + 1;

  // Big view: all pages, or only the ticked ones; closes when none is left
  const viewPages = zoomPicked ? picked : visible;
  const zoomAt = zoom == null || !viewPages.length ? null : Math.min(zoom, viewPages.length - 1);
  const openView = (i, onlyPicked = false, crop = false) => { setZoomPicked(onlyPicked); setCropping(crop); setZoom(i); };
  const closeView = useCallback(() => { setZoom(null); setCropping(false); }, []);
  const removePicked = () => {
    setPages((ps) => ps.map((p) => (sel.has(p.key) ? { ...p, del: true } : p)));
    setSel(new Set());
  };
  const restore = () => setPages((ps) => ps.map((p) => ({ ...p, del: false })));

  // A new PDF of the given pages (in order, with their rotation and crop). loaded: pdf-lib documents by file id,
  // shared by the parts of a split (each file read once)
  const makePdf = async (list, loaded = {}) => {
    const out = await PDFDocument.create();
    // Copy each file's pages in one go (shared fonts/images copied once), then add them in the shown order
    const copied = {};
    for (const id of new Set(list.map((p) => p.src))) {
      loaded[id] ||= await PDFDocument.load(await srcs[id].file.arrayBuffer());
      const nums = [...new Set(list.filter((p) => p.src === id).map((p) => p.n))];
      const got = await out.copyPages(loaded[id], nums.map((n) => n - 1));
      nums.forEach((n, i) => { copied[`${id}-${n}`] = got[i]; });
    }
    for (const p of list) {
      const pg = copied[p.key];
      pg.setRotation(degrees((pg.getRotation().angle + p.rot) % 360));
      if (p.crop) {
        const r = toPageRect(pg, p.crop);
        pg.setCropBox(r.x, r.y, r.width, r.height);
      }
      out.addPage(pg);
    }
    return new Blob([await out.save()], { type: 'application/pdf' });
  };
  const failMsg = (e) => (e?.message?.includes('encrypted') ? 'File có mật khẩu: gỡ mật khẩu trước (công cụ Gỡ mật khẩu) rồi sửa.' : 'Không tạo được file PDF mới.');
  const firstName = () => base(srcs[visible[0].src].file.name);

  // Writes the given pages to a new PDF and hands it to the results list
  const build = async (list, suffix) => {
    setBusy(true);
    setMsg('');
    try {
      onDone({ name: `${firstName()}_${suffix}.pdf`, blob: await makePdf(list), pages: list.length });
    } catch (e) {
      setMsg(failMsg(e));
    }
    setBusy(false);
  };
  // Nothing ticked: save every page. Some ticked: save only those (in their order)
  const toSave = picked.length ? picked : visible;
  const save = () => build(toSave, picked.length && picked.length < visible.length ? 'tach' : 'da_sua');

  // Split the pages as they are now (after deleting, rotating, cropping) into several files
  const runSplit = async () => {
    setMenu(null);
    setBusy(true);
    setMsg('');
    try {
      let parts = []; // [{ list, name }]
      if (split.mode === 'count') {
        const n = Math.max(1, Math.round(split.n) || 1);
        for (let i = 0; i < visible.length; i += n) parts.push({ list: visible.slice(i, i + n) });
      } else if (split.mode === 'chapter') {
        const starts = {}; // page key -> chapter title
        for (const [id, s] of Object.entries(srcs)) {
          for (const c of await chapters(s.doc)) starts[`${id}-${c.n}`] ??= c.title;
        }
        for (const p of visible) {
          if (p.key in starts || !parts.length) parts.push({ list: [], name: starts[p.key] ?? 'mo_dau' });
          parts[parts.length - 1].list.push(p);
        }
        if (parts.length < 2) throw new Error('nochapter');
      } else {
        // By size: estimate each page alone (shared fonts counted on every page, so parts stay under the limit),
        // fill parts in order, cut a part in two if it still comes out too big
        const limit = Math.max(0.2, Number(split.mb) || 5) * 1048576;
        const loaded = {};
        const est = [];
        for (let i = 0; i < visible.length; i++) {
          setMsg(`Đang ước tính dung lượng trang ${i + 1}/${visible.length}…`);
          est.push((await makePdf([visible[i]], loaded)).size);
        }
        let cur = { list: [], size: 0 };
        visible.forEach((p, i) => {
          if (cur.list.length && cur.size + est[i] > limit) { parts.push(cur); cur = { list: [], size: 0 }; }
          cur.list.push(p);
          cur.size += est[i];
        });
        parts.push(cur);
      }
      const loaded = {};
      const made = [];
      const queue = [...parts];
      while (queue.length) {
        const part = queue.shift();
        const blob = await makePdf(part.list, loaded);
        if (split.mode === 'size' && blob.size > Number(split.mb) * 1048576 && part.list.length > 1) {
          const h = Math.ceil(part.list.length / 2);
          queue.unshift({ list: part.list.slice(0, h) }, { list: part.list.slice(h) });
          continue;
        }
        made.push({ ...part, blob });
        setMsg(`Đã tạo ${made.length} file…`);
      }
      const stem = firstName();
      // Results are listed newest first: add the last part first so that part 1 ends up on top
      made.map((m, i) => ({ name: `${stem}_${m.name ? slug(m.name) : 'phan' + (i + 1)}.pdf`, blob: m.blob, pages: m.list.length }))
        .reverse().forEach(onDone);
      setMsg(`Đã tách thành ${made.length} file, xem ở phần Kết quả bên dưới.`);
    } catch (e) {
      setMsg(e?.message === 'nochapter' ? 'File không có mục lục (bookmark) để tách theo chương.' : failMsg(e));
    }
    setBusy(false);
  };

  // Tick the pages that look blank, for the user to check (Xem) and delete
  const findBlank = async () => {
    setBusy(true);
    const found = new Set();
    for (let i = 0; i < visible.length; i++) {
      setMsg(`Đang xem trang ${i + 1}/${visible.length}…`);
      const p = visible[i];
      try { if (await looksBlank(srcs[p.src].doc, p.n)) found.add(p.key); } catch { /* skip */ }
    }
    setSel(found);
    setMsg(found.size ? `Có ${found.size} trang có vẻ trắng, đã chọn sẵn. Bấm “Xem” để kiểm tra, rồi “Xoá ${found.size} trang”.` : 'Không thấy trang trắng nào.');
    setBusy(false);
  };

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
            <span>Chọn nhiều file để gộp. Làm ngay trên trình duyệt, file không gửi lên máy chủ.</span>
          </span>
          <input type="file" accept={ACCEPT.pdf.attr} multiple onChange={(e) => { add(e.target.files, false); e.target.value = ''; }} />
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

      <div className="pe-tools">
        <div className="pe-menu">
          <button type="button" className="btn ghost small" aria-expanded={menu === 'split'} disabled={busy || !visible.length}
            onClick={() => setMenu(menu === 'split' ? null : 'split')}>
            <Icon name="scissors" size={15} /> Tách file <Icon name="down" size={14} />
          </button>
          {menu === 'split' && (
            <div className="pe-pop" role="dialog" aria-label="Tách file">
              <h3>Tách {visible.length} trang thành nhiều file</h3>
              <label className="check"><input type="radio" name="pe-split" checked={split.mode === 'count'} onChange={() => setSplit((s) => ({ ...s, mode: 'count' }))} />
                Mỗi <input type="number" min={1} max={visible.length} value={split.n} onFocus={() => setSplit((s) => ({ ...s, mode: 'count' }))}
                  onChange={(e) => setSplit((s) => ({ ...s, mode: 'count', n: e.target.value }))} aria-label="Số trang mỗi file" /> trang một file
              </label>
              <label className="check"><input type="radio" name="pe-split" checked={split.mode === 'chapter'} onChange={() => setSplit((s) => ({ ...s, mode: 'chapter' }))} />
                Theo chương (mục lục của file)
              </label>
              <label className="check"><input type="radio" name="pe-split" checked={split.mode === 'size'} onChange={() => setSplit((s) => ({ ...s, mode: 'size' }))} />
                Mỗi file tối đa <input type="number" min={0.2} step={0.5} value={split.mb} onFocus={() => setSplit((s) => ({ ...s, mode: 'size' }))}
                  onChange={(e) => setSplit((s) => ({ ...s, mode: 'size', mb: e.target.value }))} aria-label="Dung lượng tối đa (MB)" /> MB
              </label>
              <small>Dùng các trang như đang thấy (đã xoá, xoay, cắt lề). Mỗi phần là một file ở mục Kết quả.</small>
              <div className="row">
                <button type="button" className="btn small" onClick={runSplit}>Tách</button>
                <button type="button" className="btn ghost small" onClick={() => setMenu(null)}>Đóng</button>
              </div>
            </div>
          )}
        </div>
        <button type="button" className="btn ghost small" disabled={busy || !visible.length} onClick={findBlank}>
          <Icon name="blank" size={15} /> Tìm trang trắng
        </button>
        <button type="button" className="btn ghost small" disabled={!visible.length}
          onClick={() => (picked.length ? openView(0, true, true) : openView(0, false, true))}>
          <Icon name="crop" size={15} /> Cắt lề{picked.length ? ` ${picked.length} trang` : ''}
        </button>
      </div>

      {visible.length > 0 && (
        <form className="pe-quick" onSubmit={pickPages}>
          <label htmlFor={pageInputId}>Chọn nhanh trang</label>
          <input id={pageInputId} type="text" value={pageInput} placeholder="VD: 7,8 hoặc 7-10"
            disabled={busy} autoComplete="off" spellCheck={false}
            aria-invalid={!!pageError} aria-describedby={`${pageInputId}-help`}
            onChange={(e) => { setPageInput(e.target.value); setPageError(''); }} />
          <button type="submit" className="btn ghost small" disabled={busy || !pageInput.trim()}>Chọn trang</button>
          <small id={`${pageInputId}-help`} className={pageError ? 'pe-quick-error' : ''} role={pageError ? 'alert' : undefined}>
            {pageError || `Nhập số trang từ 1 đến ${visible.length}, theo thứ tự đang hiển thị. Có thể kết hợp: 1,3,7-10. Lựa chọn mới thay thế lựa chọn hiện tại.`}
          </small>
        </form>
      )}

      {picked.length > 0 && (
        <div className="pe-sel">
          <label className="check">
            <input type="checkbox" checked={allPicked} ref={(el) => { if (el) el.indeterminate = !allPicked; }} onChange={pickAll} />
            Chọn tất cả
          </label>
          <span className="pe-sel-n">Đã chọn {picked.length} / {visible.length} trang</span>
          <span className="pe-sel-list" title={'Trang ' + ranges(pickedNos)}>Trang {ranges(pickedNos)}</span>
          <div className="pe-sel-acts">
            <button type="button" className="btn ghost small" onClick={() => openView(0, true)}><Icon name="eye" size={15} /> Xem {picked.length} trang</button>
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
              onRotate={() => rotate(p.key)} onDelete={() => remove(p.key)} onZoom={() => openView(i)} />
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

      {zoomAt != null && (
        <PageViewer docs={Object.fromEntries(Object.entries(srcs).map(([k, v]) => [k, v.doc]))} pages={viewPages} at={zoomAt}
          onGo={setZoom} onClose={closeView} paintOf={(p) => cropPaint(p.crop)}
          title={(page, at) => (zoomPicked ? `Trang ${noOf(page.key)} · ${at + 1} / ${viewPages.length} trang đã chọn` : `Trang ${at + 1} / ${viewPages.length}`)}
          crop={cropping ? { value: viewPages[zoomAt].crop, onChange: (c) => setCrop([viewPages[zoomAt].key], c) } : null}
          actions={(page) => (cropping ? (
            <span className="pe-crop-bar">
              <span>Kéo trên trang để chọn phần giữ lại</span>
              {page.crop && viewPages.length > 1 && (
                <button type="button" className="btn small ghost" onClick={() => setCrop(viewPages.map((p) => p.key), page.crop)}>
                  Áp cho {zoomPicked ? `${viewPages.length} trang đã chọn` : `tất cả ${viewPages.length} trang`}
                </button>
              )}
              {page.crop && <button type="button" className="btn small ghost" onClick={() => setCrop([page.key], undefined)}>Bỏ cắt</button>}
              <button type="button" className="btn small" onClick={() => setCropping(false)}>Xong</button>
            </span>
          ) : (
            <>
              <label className="pe-act pe-lb-tick" title={sel.has(page.key) ? 'Bỏ chọn' : 'Chọn trang'}>
                <input type="checkbox" checked={sel.has(page.key)} onChange={() => togglePick(page.key)} aria-label="Chọn trang" />
              </label>
              <button type="button" className="pe-act" onClick={() => setCropping(true)} aria-label="Cắt lề" title="Cắt lề"><Icon name="crop" size={18} /></button>
              <button type="button" className="pe-act" onClick={() => rotate(page.key)} aria-label="Xoay trang" title="Xoay phải 90°"><Icon name="rotate" size={18} /></button>
              <DelBtn key={page.key} label="Xoá trang" size={18} onDelete={() => remove(page.key)} />
            </>
          ))} />
      )}
    </>
  );
}
