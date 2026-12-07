import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import Icon from './Icon.jsx';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const MIN_W = 96;     // = minmax(96px, 1fr) of .pp-pages in styles.css
const GAP = 10;       // = its column gap

/** Opens a PDF in pdf.js (in the browser, the file is not sent anywhere). Returns { doc, destroy }. */
export async function openPdf(file) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  const doc = await task.promise;
  return { doc, destroy: () => task.destroy() };
}

export const readError = (e) => (e?.name === 'PasswordException'
  ? 'File có mật khẩu, không xem trước được.' : 'Không đọc được file này để xem trước.');

/**
 * Page n of a pdf.js document drawn on a canvas, width css px, turned by rot degrees (on top of the page's own
 * rotation). height: also fit in this many css px (big view). lazy: draw only once it scrolls into view.
 * paint(ctx, pxPerPt, widthPt, heightPt, { page, vp, n, live }): drawn on top of the page (preview of a tool, see
 * previews.js); a new paint redraws from a kept copy of the page, without rendering the PDF again. It may be async
 * (reads the page text): live() is false once a newer paint started.
 */
export function PageImage({ doc, n, width, height, rot = 0, lazy = true, className = 'pp-sheet', paint }) {
  const box = useRef(null);
  const [state, setState] = useState('wait'); // wait | done | fail
  const drawn = useRef(null); // { canvas, base, k, w, h }
  const paintRef = useRef(paint);
  paintRef.current = paint;
  const turn = useRef(0); // which repaint is the latest (a paint may still be reading the page text)
  const repaint = () => {
    const d = drawn.current;
    if (!d) return;
    const me = ++turn.current;
    const ctx = d.canvas.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(d.base, 0, 0);
    if (!paintRef.current) return;
    ctx.save();
    const r = paintRef.current(ctx, d.k, d.w, d.h, { page: d.page, vp: d.vp1, n, live: () => me === turn.current });
    if (r?.then) r.catch(() => {}).finally(() => ctx.restore()); else ctx.restore();
  };
  useEffect(repaint, [paint]);

  useEffect(() => {
    const el = box.current;
    let task = null;
    let gone = false;
    const draw = async () => {
      try {
        const page = await doc.getPage(n);
        if (gone) return;
        const rotation = (page.rotate + rot) % 360;
        const vp1 = page.getViewport({ scale: 1, rotation });
        const css = height ? Math.min(width / vp1.width, height / vp1.height) : width / vp1.width;
        // Zoomed in or a very long page: keep the canvas within what browsers draw (side 16k px, ~24 M pixels)
        let px = css * Math.min(2, window.devicePixelRatio || 1);
        px = Math.min(px, 16000 / vp1.width, 16000 / vp1.height, Math.sqrt(24e6 / (vp1.width * vp1.height)));
        const vp = page.getViewport({ scale: px, rotation });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        if (height) canvas.style.width = Math.round(vp1.width * css) + 'px';
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        task = page.render({ canvasContext: ctx, viewport: vp });
        await task.promise;
        if (gone) return;
        el.querySelector('canvas')?.remove();
        el.prepend(canvas);
        const base = document.createElement('canvas');
        base.width = canvas.width;
        base.height = canvas.height;
        base.getContext('2d').drawImage(canvas, 0, 0);
        drawn.current = { canvas, base, k: vp.width / vp1.width, w: vp1.width, h: vp1.height, page, vp1 };
        repaint();
        setState('done');
      } catch (e) {
        if (!gone && e?.name !== 'RenderingCancelledException') setState('fail');
      }
    };
    let io = null;
    if (lazy) {
      io = new IntersectionObserver((es) => {
        if (es.some((x) => x.isIntersecting)) { io.disconnect(); draw(); }
      }, { rootMargin: '200px' });
      io.observe(el);
    } else draw();
    return () => { gone = true; io?.disconnect(); task?.cancel(); };
  }, [doc, n, width, height, rot, lazy]);

  return <div className={className + ' ' + state} ref={box}>{state === 'fail' && <span>Lỗi</span>}</div>;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

/**
 * Page n drawn at dpi and encoded in the browser (no server): returns a Blob, or throws. GIF is not encodable here.
 * A browser that refuses so big a canvas (Safari: ~16.7 M pixels, an A4 page above ~420 dpi) gets a smaller image.
 */
export async function pageToImage(doc, n, dpi, format) {
  try {
    return await drawPage(doc, n, dpi, format, Infinity);
  } catch {
    return drawPage(doc, n, dpi, format, 16_000_000);
  }
}

async function drawPage(doc, n, dpi, format, max) {
  const page = await doc.getPage(n);
  let scale = dpi / 72;
  const vp1 = page.getViewport({ scale: 1 });
  if (vp1.width * vp1.height * scale * scale > max) scale = Math.sqrt(max / (vp1.width * vp1.height));
  const vp = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  const blob = await new Promise((ok) => canvas.toBlob(ok, MIME[format] || 'image/png', 0.92));
  canvas.width = canvas.height = 0; // free the memory now
  if (!blob) throw new Error('canvas');
  return blob;
}

/**
 * Big view of pages: page fitted between the top bar and a strip of all pages, ← → and Esc keys.
 * pages: [{ key, src, n, rot }], docs: src -> pdf.js document, actions(page): extra buttons in the top bar.
 * paintOf(page): paint of one page (instead of paint for all). title(page, at): text of the top bar.
 * crop { value, onChange }: drag on the page to draw the part to keep, fractions of the shown page from its
 * bottom-left corner { x0, y0, x1, y1 }.
 */
export function PageViewer({ docs, pages, at, onGo, onClose, actions, paint, paintOf, title, crop }) {
  const page = pages[at];
  const close = useRef(null);
  const strip = useRef(null);
  const area = useRef(null);
  const [fit, setFit] = useState(null);
  // Zoom: mode 'page' = whole page in view, 'width' = page as wide as the view (scroll down), times z.
  // Until the user picks, a very long page (Gộp thành 1 trang dài) opens as wide as the view.
  const [zoom, setZoom] = useState(null); // { mode, z } once picked
  const [tall, setTall] = useState(false);
  const { mode, z } = zoom || { mode: tall ? 'width' : 'page', z: 1 };
  const zoomBy = (k) => setZoom((p) => {
    const cur = p || { mode: tall ? 'width' : 'page', z: 1 };
    return { mode: cur.mode, z: Math.min(8, Math.max(0.25, Math.round(cur.z * k * 100) / 100)) };
  });
  useEffect(() => {
    let gone = false;
    docs[page.src]?.getPage(page.n).then((pg) => {
      const vp = pg.getViewport({ scale: 1, rotation: (pg.rotate + (page.rot || 0)) % 360 });
      if (!gone) setTall(vp.height / vp.width > 2.2);
    }).catch(() => {});
    return () => { gone = true; };
  }, [docs, page.src, page.n, page.rot]);
  useEffect(() => {
    const el = area.current;
    // Ctrl + wheel (and pinch on a touchpad) zooms the page instead of the whole browser
    const wheel = (e) => { if (!e.ctrlKey || crop) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });
  useEffect(() => {
    const key = (e) => {
      if (!crop && (e.key === '+' || e.key === '=')) zoomBy(1.25);
      else if (!crop && e.key === '-') zoomBy(0.8);
      else if (!crop && e.key === '0') setZoom({ mode: 'page', z: 1 });
      else if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && at > 0) onGo(at - 1);
      else if (e.key === 'ArrowRight' && at < pages.length - 1) onGo(at + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  useEffect(() => { close.current?.focus(); }, []);
  useEffect(() => {
    strip.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }, [at]);
  useEffect(() => {
    const el = area.current;
    const ro = new ResizeObserver(() => setFit({ w: Math.min(1000, el.clientWidth), h: el.clientHeight, all: el.clientWidth }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const out = (e) => { if (e.target === e.currentTarget) onClose(); };
  return (
    <div className="pe-lb" role="dialog" aria-modal="true" aria-label={`Trang ${at + 1}`} onClick={out}>
      <div className="pe-lb-bar">
        <span className="mono">{title ? title(page, at) : `Trang ${at + 1} / ${pages.length}`}</span>
        {!crop && (
          <span className="pe-zoomer" role="group" aria-label="Phóng to, thu nhỏ">
            <button type="button" className="pe-act" onClick={() => zoomBy(0.8)} aria-label="Thu nhỏ" title="Thu nhỏ (-)"><Icon name="zoomout" size={17} /></button>
            <button type="button" className="pe-zoom-v mono" onClick={() => setZoom({ mode: 'page', z: 1 })} title="Về vừa trang (0)">{Math.round(z * 100)}%</button>
            <button type="button" className="pe-act" onClick={() => zoomBy(1.25)} aria-label="Phóng to" title="Phóng to (+, Ctrl + lăn chuột)"><Icon name="search" size={17} /></button>
            <button type="button" className={'pe-act' + (mode === 'page' && z === 1 ? ' on' : '')} onClick={() => setZoom({ mode: 'page', z: 1 })} aria-label="Vừa trang" title="Thấy cả trang"><Icon name="fitp" size={17} /></button>
            <button type="button" className={'pe-act' + (mode === 'width' && z === 1 ? ' on' : '')} onClick={() => setZoom({ mode: 'width', z: 1 })} aria-label="Vừa chiều rộng" title="Vừa chiều rộng, cuộn xuống để đọc"><Icon name="fitw" size={17} /></button>
          </span>
        )}
        {actions?.(page, at)}
        <button type="button" className="pe-act" ref={close} onClick={onClose} aria-label="Đóng" title="Đóng (Esc)"><Icon name="x" size={18} /></button>
      </div>
      <button type="button" className="pe-lb-nav prev" disabled={at === 0} onClick={() => onGo(at - 1)} aria-label="Trang trước"><Icon name="left" size={22} /></button>
      <div className={'pe-lb-page' + (!crop && (mode === 'width' || z > 1) ? ' zoomed' : '')} ref={area} onClick={out}>
        {fit && !crop && <PageImage key={page.key} doc={docs[page.src]} n={page.n} width={(mode === 'width' ? fit.all - 40 : fit.w) * z}
          height={mode === 'width' ? 1e7 : fit.h * z} rot={page.rot || 0} lazy={false} className="pe-lb-sheet" paint={paintOf ? paintOf(page) : paint} />}
        {fit && crop && (
          <div className="pe-lb-crop">
            <CropArea value={crop.value} onChange={crop.onChange}>
              <PageImage key={page.key + '-' + (page.rot || 0)} doc={docs[page.src]} n={page.n} width={fit.w} height={fit.h} rot={page.rot || 0} lazy={false} className="pe-lb-sheet" />
            </CropArea>
          </div>
        )}
      </div>
      <button type="button" className="pe-lb-nav next" disabled={at === pages.length - 1} onClick={() => onGo(at + 1)} aria-label="Trang sau"><Icon name="right" size={22} /></button>
      <ol className="pe-strip" ref={strip} aria-label="Các trang">
        {pages.map((p, i) => (
          <li key={p.key}>
            <button type="button" aria-current={i === at ? 'true' : undefined} onClick={() => onGo(i)} aria-label={`Trang ${i + 1}`}>
              <PageImage doc={docs[p.src]} n={p.n} width={56} rot={p.rot || 0} paint={paintOf ? paintOf(p) : paint} />
              <span>{i + 1}</span>
            </button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Drag a rectangle over the page (children). value/onChange: fractions from the bottom-left corner. */
function CropArea({ value, onChange, children }) {
  const box = useRef(null);
  const [draft, setDraft] = useState(null);
  const start = useRef(null);
  const at = (e) => {
    const r = box.current.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))];
  };
  const rect = ([a, b], [c, d]) => ({ x0: Math.min(a, c), x1: Math.max(a, c), y0: Math.min(b, d), y1: Math.max(b, d) });
  const down = (e) => { e.preventDefault(); box.current.setPointerCapture(e.pointerId); start.current = at(e); setDraft(rect(start.current, start.current)); };
  const move = (e) => { if (start.current) setDraft(rect(start.current, at(e))); };
  const up = (e) => {
    if (!start.current) return;
    const r = rect(start.current, at(e));
    start.current = null;
    setDraft(null);
    if (r.x1 - r.x0 > 0.03 && r.y1 - r.y0 > 0.03) onChange(r); // a click, not a drag: keep the old box
  };
  const c = draft || value;
  return (
    <div className="pe-lb-crop-wrap crop-on" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {children}
      {c && <div className="pe-cropbox" style={{ left: c.x0 * 100 + '%', top: (1 - c.y1) * 100 + '%', width: (c.x1 - c.x0) * 100 + '%', height: (c.y1 - c.y0) * 100 + '%' }} />}
    </div>
  );
}

const IMG = /\.(png|jpe?g|webp|gif)$/i;
const TXT = /\.(json|txt|js|md|csv|xml)$/i;
/** Whether a result file can be shown by ResultViewer (PDF pages, one image, or text such as a JSON report). */
export const canView = (name) => /\.pdf$/i.test(name) || IMG.test(name) || TXT.test(name);

/** Big view of a result file before it is downloaded: every page of a PDF, or the image. All in the browser. */
export function ResultViewer({ blob, name, onClose }) {
  const isImg = IMG.test(name);
  const isTxt = TXT.test(name);
  const [text, setText] = useState(null);
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [at, setAt] = useState(0);
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (isTxt) {
      blob.text().then((t) => {
        // JSON (file information, signature check): indented to be readable
        try { setText(/\.json$/i.test(name) ? JSON.stringify(JSON.parse(t), null, 2) : t); } catch { setText(t); }
      });
      return undefined;
    }
    if (isImg) {
      const u = URL.createObjectURL(blob);
      setUrl(u);
      return () => URL.revokeObjectURL(u);
    }
    let pdf = null;
    let gone = false;
    openPdf(blob).then((p) => { if (gone) p.destroy(); else { pdf = p; setDoc(p.doc); } })
      .catch((e) => { if (!gone) setErr(readError(e)); });
    return () => { gone = true; pdf?.destroy(); };
  }, [blob, isImg, isTxt, name]);
  useEffect(() => {
    if (doc) return undefined; // PageViewer handles its own keys
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doc, onClose]);

  if (doc) {
    const pages = Array.from({ length: doc.numPages }, (_, i) => ({ key: i + 1, src: 0, n: i + 1 }));
    return <PageViewer docs={{ 0: doc }} pages={pages} at={at} onGo={setAt} onClose={onClose} />;
  }
  const out = (e) => { if (e.target === e.currentTarget) onClose(); };
  return (
    <div className="pe-lb rv" role="dialog" aria-modal="true" aria-label={name} onClick={out}>
      <div className="pe-lb-bar">
        <span className="rv-name">{name}</span>
        <button type="button" className="pe-act" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)" autoFocus><Icon name="x" size={18} /></button>
      </div>
      <div className="pe-lb-page rv-body" onClick={out}>
        {isTxt ? <pre className="rv-text">{text ?? 'Đang đọc file…'}</pre>
          : isImg ? (url && <img src={url} alt={name} />) : <p className="rv-note">{err || 'Đang đọc file…'}</p>}
      </div>
    </div>
  );
}

/**
 * Page thumbnails of one PDF: one row (as many pages as fit), "Xem tất cả N trang" shows the rest.
 * Every page has a magnifier (big view). Optional quick actions:
 *   picked / onPick(n)   tick boxes (1-based page numbers)
 *   download             { format, dpi, name } -> download icon: that page as an image, made in the browser
 *   paint                drawn over every page (preview of the result, e.g. the watermark)
 */
export default function PagePreview({ file, picked, onPick, onPickAll, download, paint }) {
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);
  const [cols, setCols] = useState(6);
  const [zoom, setZoom] = useState(null);
  const [saving, setSaving] = useState(0);
  const [note, setNote] = useState('');
  const list = useRef(null);

  useEffect(() => {
    let pdf = null;
    let gone = false;
    setDoc(null);
    setErr('');
    openPdf(file).then((p) => { if (gone) p.destroy(); else { pdf = p; setDoc(p.doc); } })
      .catch((e) => { if (!gone) setErr(readError(e)); });
    return () => { gone = true; pdf?.destroy(); }; // frees the worker's copy of the file
  }, [file]);

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCols(Math.max(1, Math.floor((el.clientWidth + GAP) / (MIN_W + GAP)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);

  if (err) return <p className="pp-note">{err}</p>;
  if (!doc) return <p className="pp-note">Đang đọc file…</p>;

  const total = doc.numPages;
  const shown = all ? total : Math.min(cols, total);
  const pages = Array.from({ length: total }, (_, i) => ({ key: i + 1, src: 0, n: i + 1 }));
  const nPicked = picked?.size || 0;
  const canSave = download && MIME[download.format];

  const save = async (n) => {
    if (!canSave) return;
    setSaving(n);
    setNote('');
    try {
      const blob = await pageToImage(doc, n, download.dpi, download.format);
      const ext = download.format === 'jpeg' ? 'jpg' : download.format;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${download.name}_trang_${n}.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch {
      setNote(`Không tạo được ảnh trang ${n} trên trình duyệt này. Dùng nút chuyển bên dưới.`);
    }
    setSaving(0);
  };
  const saveBtn = (n, size) => download && (
    <button type="button" className="pe-act" disabled={!canSave || saving === n} onClick={() => save(n)}
      aria-label={`Tải ảnh trang ${n}`}
      title={canSave ? `Tải ngay trang ${n} thành ảnh ${download.format.toUpperCase()} ${download.dpi} dpi` : 'GIF: dùng nút chuyển bên dưới'}>
      <Icon name={saving === n ? 'busy' : 'download'} size={size} />
    </button>
  );

  return (
    <div className="pp">
      {onPick && nPicked > 0 && (
        <div className="pp-picked">
          <label className="check">
            <input type="checkbox" checked={nPicked === total} ref={(el) => { if (el) el.indeterminate = nPicked < total; }}
              onChange={() => onPickAll(nPicked === total ? [] : pages.map((p) => p.n))} />
            Chọn tất cả
          </label>
          <span>Chỉ chuyển {nPicked} / {total} trang đã chọn</span>
          <button type="button" className="ib" onClick={() => onPickAll([])} aria-label="Bỏ chọn" title="Bỏ chọn"><Icon name="x" size={15} /></button>
        </div>
      )}
      <ol className="pp-pages" ref={list}>
        {pages.slice(0, shown).map((p, i) => {
          const on = !!picked?.has(p.n);
          return (
            <li key={p.key} className={'pe-page pp-page' + (on ? ' picked' : '')}>
              <div className={'pe-frame' + (nPicked ? ' picking' : '')}>
                <PageImage doc={doc} n={p.n} width={110} paint={paint} />
                {onPick && (
                  <label className="pe-tick" title={on ? 'Bỏ chọn' : 'Chỉ chuyển các trang được chọn'}>
                    <input type="checkbox" checked={on} onChange={() => onPick(p.n)} aria-label={`Chọn trang ${p.n}`} />
                  </label>
                )}
                <button type="button" className="pe-zoom" onClick={() => setZoom(i)} aria-label={`Xem lớn trang ${p.n}`}><Icon name="search" size={15} /></button>
                {download && <div className="pe-acts">{saveBtn(p.n, 14)}</div>}
              </div>
              <span className="pp-n">{p.n}</span>
            </li>
          );
        })}
      </ol>
      {total > cols && (
        <button type="button" className="pp-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? 'Thu gọn' : `Xem tất cả ${total} trang`}
        </button>
      )}
      {note && <p className="warn" role="status">{note}</p>}
      {zoom != null && (
        <PageViewer docs={{ 0: doc }} pages={pages} at={zoom} onGo={setZoom} onClose={() => setZoom(null)} paint={paint}
          actions={(pg) => (
            <>
              {onPick && (
                <label className="pe-act pe-lb-tick" title="Chọn trang">
                  <input type="checkbox" checked={!!picked?.has(pg.n)} onChange={() => onPick(pg.n)} aria-label={`Chọn trang ${pg.n}`} />
                </label>
              )}
              {saveBtn(pg.n, 18)}
            </>
          )} />
      )}
    </div>
  );
}
