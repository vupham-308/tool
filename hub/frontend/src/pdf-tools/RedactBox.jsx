import { useEffect, useRef, useState } from 'react';
import Field from './Fields.jsx';
import Icon from './Icon.jsx';
import { openPdf, PageImage, readError } from './PagePreview.jsx';
import { boxCount, boxedPages, boxOf, imageOut, isPdfFile, redactImage, redactPdf } from './redact.js';
import { ACCEPT } from './tools.js';

// "Bôi đen bằng tay": drag boxes over what to hide on the pages of a PDF or on an image (scan, photo of an ID card…),
// then the boxes are burnt into the pixels in the browser (redact.js). The file is never sent to the server.

const COLOR = { key: 'color', label: 'Màu ô phủ', type: 'color' };
const DPI = { key: 'dpi', label: 'Độ nét trang đã bôi', type: 'segment', options: [['150', 'Vừa'], ['200', 'Nét'], ['300', 'Rất nét']] };
const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
const base = (name) => name.replace(/\.[^.]+$/, '');

/** The page or image with its boxes: drag on it to add one, × to remove one. */
function Sheet({ children, boxes, color, onAdd, onRemove }) {
  const wrap = useRef(null);
  const start = useRef(null);
  const [draft, setDraft] = useState(null);
  const at = (e) => {
    const r = wrap.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (e) => {
    if (e.button !== 0 || e.target.closest('.rb-del')) return;
    e.preventDefault();
    wrap.current.setPointerCapture(e.pointerId);
    start.current = at(e);
  };
  const move = (e) => { if (start.current) setDraft(boxOf(start.current, at(e))); };
  const up = (e) => {
    if (!start.current) return;
    const b = boxOf(start.current, at(e));
    start.current = null;
    setDraft(null);
    if (b) onAdd(b);
  };
  const cancel = () => { start.current = null; setDraft(null); };
  const style = (b) => ({ left: b.x * 100 + '%', top: b.y * 100 + '%', width: b.w * 100 + '%', height: b.h * 100 + '%' });
  return (
    <div className="rb-sheet" ref={wrap} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}>
      {children}
      {boxes.map((b, i) => (
        <span key={i} className="rb-box" style={{ ...style(b), background: color }}>
          <button type="button" className="rb-del" onClick={() => onRemove(i)} aria-label={`Bỏ ô ${i + 1}`} title="Bỏ ô này">
            <Icon name="x" size={12} />
          </button>
        </span>
      ))}
      {draft && <span className="rb-box draft" style={{ ...style(draft), background: color }} />}
    </div>
  );
}

export default function RedactBox({ tool, onDone }) {
  const [file, setFile] = useState(null);
  const [pdf, setPdf] = useState(null);       // pdf.js document
  const [img, setImg] = useState('');         // object URL of an image
  const [err, setErr] = useState('');
  const [n, setN] = useState(1);
  const [byPage, setByPage] = useState({});   // page -> [box]
  const [color, setColor] = useState('#000000');
  const [dpi, setDpi] = useState('200');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [fit, setFit] = useState(null);       // { w, h } room for the page, css px
  const stage = useRef(null);
  const isPdf = !!file && isPdfFile(file);
  const pages = pdf?.numPages || 1;
  const boxes = byPage[n] || [];
  const count = boxCount(byPage);
  const marked = boxedPages(byPage);

  const choose = (list) => {
    const all = [...list];
    const f = all.find(ACCEPT.pdfimg.test);
    setErr(!f ? 'Chọn file PDF hoặc ảnh.' : all.length > 1 ? 'Mỗi lần bôi một file: đã lấy file đầu tiên.' : '');
    if (!f) return;
    setFile(f);
    setByPage({});
    setN(1);
  };

  // Open the chosen file: pdf.js for a PDF, an object URL for an image
  useEffect(() => {
    setPdf(null);
    setImg('');
    if (!file) return undefined;
    if (!isPdfFile(file)) {
      const u = URL.createObjectURL(file);
      setImg(u);
      return () => URL.revokeObjectURL(u);
    }
    let gone = false;
    let opened = null;
    openPdf(file).then((p) => { if (gone) p.destroy(); else { opened = p; setPdf(p.doc); } })
      .catch((e) => { if (!gone) { setErr(readError(e)); setFile(null); } });
    return () => { gone = true; opened?.destroy(); };
  }, [file]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const measure = () => setFit({ w: el.clientWidth - 28, h: Math.max(320, Math.min(window.innerHeight * 0.75, 1100)) }); // 28 = padding
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [file]);

  const setBoxes = (fn) => setByPage((m) => {
    const next = fn(m[n] || []);
    const out = { ...m };
    if (next.length) out[n] = next; else delete out[n];
    return out;
  });

  // Ctrl+Z: remove the last box of the page; ← → other pages
  useEffect(() => {
    if (!file) return undefined;
    const key = (e) => {
      if (e.target.closest?.('input, textarea, select')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); setBoxes((l) => l.slice(0, -1)); }
      else if (e.key === 'ArrowLeft' && n > 1) setN(n - 1);
      else if (e.key === 'ArrowRight' && n < pages) setN(n + 1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const make = async () => {
    setBusy(true);
    setErr('');
    try {
      if (isPdf) {
        const blob = await redactPdf(file, byPage, color, Number(dpi));
        onDone({ name: `${base(file.name)}_${tool.suffix}.pdf`, blob,
          meta: `${tool.name} · ${marked.length}/${pages} trang đã bôi · làm trên trình duyệt · ${kb(blob.size)}` });
      } else {
        const blob = await redactImage(file, byPage[1] || [], color);
        onDone({ name: `${base(file.name)}_${tool.suffix}.${imageOut(file).ext}`, blob,
          meta: `${tool.name} · ${count} ô · làm trên trình duyệt · ${kb(blob.size)}` });
      }
    } catch (e) {
      setErr(e.message || 'Không tạo được file.');
    }
    setBusy(false);
  };

  return (
    <div className="redactbox">
      <div className="work-head">
        <span className="work-ico"><Icon name={tool.icon} size={22} /></span>
        <div>
          <h2>{tool.name}</h2>
          <p>{tool.desc}</p>
        </div>
      </div>

      {!file ? (
        <label className={'drop' + (over ? ' over' : '')}
          onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
          onDragOver={(e) => { e.preventDefault(); setOver(true); }}
          onDragLeave={(e) => { e.preventDefault(); if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
          onDrop={(e) => { e.preventDefault(); setOver(false); choose(e.dataTransfer.files); }}>
          <span className="drop-ico"><Icon name="upload" size={22} /></span>
          <span className="drop-txt">
            <strong>Chọn hoặc kéo thả file PDF hoặc ảnh</strong>
            <span>Bản scan, ảnh chụp giấy tờ, ảnh màn hình… File không rời khỏi máy bạn.</span>
          </span>
          <input type="file" accept={ACCEPT.pdfimg.attr} onChange={(e) => { choose(e.target.files); e.target.value = ''; }} />
        </label>
      ) : (
        <>
          <div className="rb-bar">
            <span className="fname" title={file.name}>{file.name}</span>
            <button type="button" className="ib" onClick={() => { setFile(null); setErr(''); }} aria-label="Bỏ file, chọn file khác" title="Chọn file khác">
              <Icon name="x" size={16} />
            </button>
            <span className="grow" />
            {isPdf && (
              <span className="rb-nav">
                <button type="button" className="ib" disabled={n === 1} onClick={() => setN(n - 1)} aria-label="Trang trước"><Icon name="left" size={16} /></button>
                <span className="mono">Trang {n} / {pages}</span>
                <button type="button" className="ib" disabled={n === pages} onClick={() => setN(n + 1)} aria-label="Trang sau"><Icon name="right" size={16} /></button>
              </span>
            )}
            {boxes.length > 0 && <button type="button" className="btn small ghost" onClick={() => setBoxes(() => [])}>Bỏ hết ô {isPdf ? 'trang này' : ''}</button>}
          </div>

          <div className="rb-stage" ref={stage}>
            {fit && (isPdf ? (pdf && (
              <Sheet boxes={boxes} color={color} onAdd={(b) => setBoxes((l) => [...l, b])} onRemove={(i) => setBoxes((l) => l.filter((_, j) => j !== i))}>
                <PageImage key={n} doc={pdf} n={n} width={fit.w} height={fit.h} lazy={false} className="rb-page" />
              </Sheet>
            )) : img && (
              <Sheet boxes={boxes} color={color} onAdd={(b) => setBoxes((l) => [...l, b])} onRemove={(i) => setBoxes((l) => l.filter((_, j) => j !== i))}>
                <img src={img} alt="" draggable={false} style={{ maxWidth: fit.w, maxHeight: fit.h }} />
              </Sheet>
            ))}
          </div>
          <p className="rb-tip">
            Kéo chuột (hoặc ngón tay) trên {isPdf ? 'trang' : 'ảnh'} để phủ ô lên chỗ cần giấu, × để bỏ ô, Ctrl+Z bỏ ô vừa kéo.
            {isPdf && ' ← → sang trang khác.'}
          </p>
          {isPdf && marked.length > 0 && (
            <div className="rb-marked">
              <span>Trang có ô:</span>
              {marked.map((p) => (
                <button key={p} type="button" className={'chip' + (p === n ? ' on' : '')} onClick={() => setN(p)}>
                  {p} <small>{byPage[p].length}</small>
                </button>
              ))}
            </div>
          )}

          <div className="opts">
            <Field f={COLOR} value={color} onChange={setColor} />
            {isPdf && <Field f={DPI} value={dpi} onChange={setDpi} />}
          </div>
          {isPdf && <p className="rb-tip">Trang có ô được chuyển thành ảnh để chắc chắn không còn chữ, ảnh nào bên dưới (không chọn, tìm chữ trên trang đó được nữa). Trang không có ô giữ nguyên.</p>}
        </>
      )}

      {err && <p className="warn" role="status">{err}</p>}

      <div className="go">
        <button className="btn" type="button" disabled={!file || !count || busy} onClick={make}>
          {busy ? 'Đang xử lý…' : count ? `Bôi đen ${count} ô` : tool.name}
        </button>
        {file && !count && <span className="why">Kéo ít nhất một ô lên chỗ cần giấu.</span>}
      </div>
    </div>
  );
}
