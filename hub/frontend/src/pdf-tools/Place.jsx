import { useEffect, useRef, useState } from 'react';
import Corner from './Corner.jsx';
import Icon from './Icon.jsx';
import { openPdf, PageImage } from './PagePreview.jsx';

// "Đánh số trang" position: one of the corner spots, or anywhere: "x:0.512,y:0.043" = centre of the text, as
// fractions of the page as shown, from its bottom-left corner (same place on every page, whatever its size).

/** "x:0.5,y:0.04" -> { x, y }, or null for a corner spot. */
export const freeAt = (v) => {
  const m = /^x:([\d.]+),y:([\d.]+)$/.exec(v || '');
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
};

/**
 * Big view of the pages of the first file with the page number on top: drag it anywhere, look at other pages,
 * then use that place for all pages. label(n) = text of page n. style: { fontFamily, fontWeight, size (pt) }.
 */
function PlaceDialog({ file, value, label, style, onApply, onClose }) {
  const [doc, setDoc] = useState(null);
  const [n, setN] = useState(1);
  const [at, setAt] = useState(() => freeAt(value) || { x: 0.5, y: 0.05 });
  const [pt, setPt] = useState(null); // shown page size in points { w, h }
  const [px, setPx] = useState(0);    // shown page height in css px
  const area = useRef(null);
  const wrap = useRef(null);
  const [fit, setFit] = useState(null);
  const dragging = useRef(false);

  useEffect(() => {
    let gone = false;
    let pdf = null;
    openPdf(file).then((p) => { if (gone) p.destroy(); else { pdf = p; setDoc(p.doc); } }).catch(() => onClose());
    return () => { gone = true; pdf?.destroy(); };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!doc) return;
    doc.getPage(n).then((pg) => { const vp = pg.getViewport({ scale: 1 }); setPt({ w: vp.width, h: vp.height }); });
  }, [doc, n]);
  useEffect(() => {
    const el = area.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setFit({ w: Math.min(900, el.clientWidth), h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc]);
  // Height of the drawn page (the wrapper follows the canvas)
  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setPx(el.clientHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, [doc, n, fit]);
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && doc && n > 1) setN(n - 1);
      else if (e.key === 'ArrowRight' && doc && n < doc.numPages) setN(n + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doc, n, onClose]);

  const move = (e) => {
    const r = wrap.current.getBoundingClientRect();
    setAt({
      x: Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)),
      y: Math.min(0.98, Math.max(0.02, 1 - (e.clientY - r.top) / r.height)),
    });
  };
  const down = (e) => { e.preventDefault(); dragging.current = true; wrap.current.setPointerCapture(e.pointerId); move(e); };
  const fontPx = pt && px ? (style.size * px) / pt.h : 12;

  return (
    <div className="pe-lb place" role="dialog" aria-modal="true" aria-label="Chọn vị trí số trang">
      <div className="pe-lb-bar">
        <span className="mono">Kéo số trang tới chỗ muốn đặt · trang {n}{doc ? ` / ${doc.numPages}` : ''}</span>
        <button type="button" className="btn small" onClick={() => onApply(`x:${at.x.toFixed(4)},y:${at.y.toFixed(4)}`)}>Dùng vị trí này cho mọi trang</button>
        <button type="button" className="pe-act" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)"><Icon name="x" size={18} /></button>
      </div>
      <button type="button" className="pe-lb-nav prev" disabled={!doc || n === 1} onClick={() => setN(n - 1)} aria-label="Trang trước"><Icon name="left" size={22} /></button>
      <div className="pe-lb-page" ref={area}>
        {doc && fit && (
          <div className="pe-lb-crop">
            <div className="pe-lb-crop-wrap place-wrap" ref={wrap} onPointerDown={down}
              onPointerMove={(e) => { if (dragging.current) move(e); }}
              onPointerUp={() => { dragging.current = false; }} onPointerCancel={() => { dragging.current = false; }}>
              <PageImage key={n} doc={doc} n={n} width={fit.w} height={fit.h - 8} lazy={false} className="pe-lb-sheet" />
              <span className="place-label" style={{ left: at.x * 100 + '%', bottom: at.y * 100 + '%', fontSize: fontPx,
                fontFamily: style.fontFamily, fontWeight: style.fontWeight }}>{label(n, doc.numPages)}</span>
            </div>
          </div>
        )}
      </div>
      <button type="button" className="pe-lb-nav next" disabled={!doc || n === doc.numPages} onClick={() => setN(n + 1)} aria-label="Trang sau"><Icon name="right" size={22} /></button>
      <p className="place-tip">Bấm hoặc kéo trên trang để đặt số trang. ← → xem trang khác để chắc không đè lên nội dung.</p>
    </div>
  );
}

/** Corner spots + "Tự chọn vị trí" (drag on a page). values: all options of the tool (text, font, size). */
export default function Place({ f, value, onChange, file, values }) {
  const [open, setOpen] = useState(false);
  const free = freeAt(value);
  const label = (n, total) => f.text(values, n, total);
  return (
    <div className="opt place-opt">
      <Corner f={{ ...f, label: f.label }} value={free ? '' : value} onChange={onChange} />
      <div className="place-free">
        <button type="button" className={'btn small ' + (free ? '' : 'ghost')} disabled={!file} onClick={() => setOpen(true)}
          title={file ? '' : 'Chọn file PDF trước'}>
          <Icon name="crop" size={15} /> {free ? 'Vị trí tự chọn · sửa' : 'Tự kéo vị trí trên trang'}
        </button>
        {free && <small>Cách trái {Math.round(free.x * 100)}%, cách đáy {Math.round(free.y * 100)}% trang</small>}
      </div>
      {open && file && (
        <PlaceDialog file={file} value={value} label={label}
          style={{ fontFamily: `pdfk-${values.font}, system-ui, sans-serif`, fontWeight: values.bold === 'true' ? 700 : 400, size: Number(values.size) || 11 }}
          onApply={(v) => { onChange(v); setOpen(false); }} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
