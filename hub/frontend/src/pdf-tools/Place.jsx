import { useEffect, useMemo, useRef, useState } from 'react';
import Corner from './Corner.jsx';
import Icon from './Icon.jsx';
import { openPdf, PageImage } from './PagePreview.jsx';
import { qrPath, spotsOf, spotsText, stampText } from './stamp.js';

// Where to put something on every page: one of the corner spots, or places dragged on a page,
// "x:0.512,y:0.043" (several joined with ";") = centre of the thing, as fractions of the page as shown, from its
// bottom-left corner (same place on every page, whatever its size).
//   f.text(values, n, total)  "Đánh số trang": one place, the text of page n
//   f.multi                   "Con dấu, mã QR": any number of places, the stamp of values (text, image, QR)

/** "x:0.5,y:0.04" -> { x, y }, or null for a corner spot. */
export const freeAt = (v) => spotsOf(v)?.[0] || null;

// Rough centre of a corner spot, to start the dialog from
const START = (code) => ({
  x: code?.[1] === 'l' ? 0.15 : code?.[1] === 'r' ? 0.85 : 0.5,
  y: code?.[0] === 'b' ? 0.07 : code?.[0] === 't' ? 0.93 : 0.5,
});

/** The stamp as drawn by pdfOps stamp, k = css px per point. */
function StampMark({ values, n, total, k, img }) {
  const kind = values.stampType;
  const qr = useMemo(() => (kind === 'qr' ? qrPath(values.qrText) : null), [kind, values.qrText]);
  const style = {};
  const w = (Number(values.width) || 120) * k;
  if (kind === 'image') return img ? <img src={img} alt="" draggable={false} style={{ ...style, width: w, display: 'block' }} /> : <span className="place-empty">Chưa chọn ảnh</span>;
  if (kind === 'qr') {
    return (
      <svg viewBox={`0 0 ${qr.n} ${qr.n}`} width={w} height={w} style={{ ...style, display: 'block' }} aria-hidden="true">
        <rect width={qr.n} height={qr.n} fill="#fff" /><path d={qr.d} fill="#000" />
      </svg>
    );
  }
  const size = (Number(values.size) || 40) * k;
  return (
    <span style={{ ...style, display: 'block', whiteSpace: 'nowrap', fontSize: size, lineHeight: 0.72, color: values.customColor,
      fontFamily: `pdfk-${values.font}, system-ui, sans-serif`, fontWeight: values.bold === 'true' ? 700 : 400 }}>
      {stampText(values.stampText, n, total) || 'Nội dung dấu'}
    </span>
  );
}

/**
 * Big view of the pages of the first file with the thing(s) on top: drag them anywhere, look at other pages,
 * then use those places for all pages.
 */
function PlaceDialog({ f, file, value, values, onApply, onClose }) {
  const multi = !!f.multi;
  const [doc, setDoc] = useState(null);
  const [n, setN] = useState(1);
  const [spots, setSpots] = useState(() => spotsOf(value) || [START(value)]);
  const [pt, setPt] = useState(null); // shown page size in points { w, h }
  const [px, setPx] = useState(0);    // shown page height in css px
  const area = useRef(null);
  const wrap = useRef(null);
  const [fit, setFit] = useState(null);
  const drag = useRef(null); // index of the spot being dragged
  const [img, setImg] = useState('');

  useEffect(() => {
    if (!(values.stampImage instanceof Blob)) return undefined;
    const u = URL.createObjectURL(values.stampImage);
    setImg(u);
    return () => URL.revokeObjectURL(u);
  }, [values.stampImage]);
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

  const where = (e) => {
    const r = wrap.current.getBoundingClientRect();
    return {
      x: Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width)),
      y: Math.min(0.98, Math.max(0.02, 1 - (e.clientY - r.top) / r.height)),
    };
  };
  const put = (i, p) => setSpots((s) => s.map((x, j) => (j === i ? p : x)));
  const down = (e) => {
    if (e.target.closest('.place-del')) return;
    e.preventDefault();
    wrap.current.setPointerCapture(e.pointerId);
    const hit = e.target.closest('[data-spot]');
    if (hit) drag.current = Number(hit.dataset.spot);
    else if (multi) { drag.current = spots.length; setSpots((s) => [...s, where(e)]); return; } // empty place: one more
    else drag.current = 0;
    put(drag.current, where(e));
  };
  const move = (e) => { if (drag.current !== null) put(drag.current, where(e)); };
  const up = () => { drag.current = null; };
  const k = pt && px ? px / pt.h : 1; // css px per point
  const total = doc?.numPages || 1;

  return (
    <div className="pe-lb place" role="dialog" aria-modal="true" aria-label="Chọn vị trí">
      <div className="pe-lb-bar">
        <span className="mono">
          {multi ? `${spots.length} vị trí · ` : ''}Trang {n}{doc ? ` / ${doc.numPages}` : ''}
        </span>
        {multi && spots.length > 1 && <button type="button" className="btn small ghost place-clear" onClick={() => setSpots(spots.slice(0, 1))}>Chỉ giữ 1</button>}
        <button type="button" className="btn small" disabled={!spots.length} onClick={() => onApply(spotsText(spots))}>
          {multi && spots.length > 1 ? `Dùng ${spots.length} vị trí này cho mọi trang` : 'Dùng vị trí này cho mọi trang'}
        </button>
        <button type="button" className="pe-act" onClick={onClose} aria-label="Đóng" title="Đóng (Esc)"><Icon name="x" size={18} /></button>
      </div>
      <button type="button" className="pe-lb-nav prev" disabled={!doc || n === 1} onClick={() => setN(n - 1)} aria-label="Trang trước"><Icon name="left" size={22} /></button>
      <div className="pe-lb-page" ref={area}>
        {doc && fit && (
          <div className="pe-lb-crop">
            <div className={'pe-lb-crop-wrap place-wrap' + (multi ? ' multi' : '')} ref={wrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
              <PageImage key={n} doc={doc} n={n} width={fit.w} height={fit.h - 8} lazy={false} className="pe-lb-sheet" />
              {spots.map((s, i) => (
                <span key={i} data-spot={i} className={'place-label' + (multi ? ' stamp' : '')} style={{ left: s.x * 100 + '%', bottom: s.y * 100 + '%',
                  ...(multi ? {} : { fontSize: (Number(values.size) || 11) * k, fontFamily: `pdfk-${values.font}, system-ui, sans-serif`, fontWeight: values.bold === 'true' ? 700 : 400 }) }}>
                  {multi ? (
                    <span className="place-mark" style={{ opacity: (Number(values.opacity) || 100) / 100, rotate: `${-(Number(values.rotation) || 0)}deg` }}>
                      <StampMark values={values} n={n} total={total} k={k} img={img} />
                    </span>
                  ) : f.text(values, n, total)}
                  {multi && spots.length > 1 && (
                    <button type="button" className="place-del" onClick={() => setSpots(spots.filter((_, j) => j !== i))} aria-label={`Bỏ vị trí ${i + 1}`} title="Bỏ vị trí này">
                      <Icon name="x" size={12} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
      <button type="button" className="pe-lb-nav next" disabled={!doc || n === doc.numPages} onClick={() => setN(n + 1)} aria-label="Trang sau"><Icon name="right" size={22} /></button>
      <p className="place-tip">
        {multi ? 'Bấm chỗ trống để thêm dấu, kéo để dời, × để bỏ. Cùng một dấu ở mọi vị trí. ' : 'Bấm hoặc kéo trên trang để đặt. '}
        ← → xem trang khác để chắc không đè lên nội dung.
      </p>
    </div>
  );
}

/** Corner spots + "Tự kéo vị trí trên trang". values: all options of the tool (text, font, size, stamp…). */
export default function Place({ f, value, onChange, file, values }) {
  const [open, setOpen] = useState(false);
  const spots = spotsOf(value);
  return (
    <div className="opt place-opt">
      <Corner f={f} value={spots ? '' : value} onChange={onChange} />
      <div className="place-free">
        <button type="button" className={'btn small ' + (spots ? '' : 'ghost')} disabled={!file} onClick={() => setOpen(true)}
          title={file ? '' : 'Chọn file PDF trước'}>
          <Icon name="crop" size={15} /> {spots ? 'Vị trí tự chọn · sửa' : f.multi ? 'Tự kéo vị trí, đặt nhiều chỗ' : 'Tự kéo vị trí trên trang'}
        </button>
        {spots && (spots.length > 1
          ? <small>{spots.length} vị trí trên mỗi trang</small>
          : <small>Cách trái {Math.round(spots[0].x * 100)}%, cách đáy {Math.round(spots[0].y * 100)}% trang</small>)}
      </div>
      {open && file && (
        <PlaceDialog f={f} file={file} value={value} values={values}
          onApply={(v) => { onChange(v); setOpen(false); }} onClose={() => setOpen(false)} />
      )}
    </div>
  );
}
