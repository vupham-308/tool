import { useEffect, useRef, useState } from 'react';
import { ACCEPT, imageFromTransfer, imageSrc, isLink, linkFromTransfer, storedImage, uploadImage } from './images.js';

/**
 * The picture of a question. zoom: a click opens it full size (not inside the flip card, which is itself a button).
 * A picture that cannot be loaded shows a short note instead of a broken image.
 */
export function QImage({ value, zoom = true, className = '' }) {
  const src = imageSrc(value);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  if (!src) return null;
  if (failed) return <span className={'q-img-missing ' + className}>Không tải được ảnh</span>;
  const img = <img className="q-img" src={src} alt="Ảnh của câu hỏi" loading="lazy" decoding="async" onError={() => setFailed(true)} />;
  if (!zoom) return <span className={'q-img-wrap ' + className}>{img}</span>;
  return (
    <>
      <button type="button" className={'q-img-wrap zoomable ' + className} onClick={() => setOpen(true)} aria-label="Phóng to ảnh" title="Bấm để phóng to">
        {img}
      </button>
      {open && <Lightbox src={src} onClose={() => setOpen(false)} />}
    </>
  );
}

function Lightbox({ src, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const d = ref.current; if (d && !d.open) d.showModal(); }, []);
  return (
    <dialog ref={ref} className="img-lightbox" aria-label="Ảnh phóng to"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onKeyDown={(e) => e.stopPropagation()}
      onClick={onClose}>
      <img src={src} alt="Ảnh của câu hỏi" />
      <button type="button" className="img-lightbox-x" aria-label="Đóng" onClick={onClose}>×</button>
    </dialog>
  );
}

/**
 * The question box (children) + its picture: choose a file, paste (Ctrl+V in the question box) or drop a picture, or
 * enter an https link. card.img is changed in place, then onChange() runs (same "edit in place" style as the rows).
 */
export function ImageField({ card, editable, onChange, label = 'câu hỏi', children }) {
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [linkOpen, setLinkOpen] = useState(false);
  const [link, setLink] = useState('');
  const [over, setOver] = useState(false);

  const set = (v) => { card.img = v; setErr(''); onChange(); };
  const upload = async (blob) => {
    setBusy(true);
    setErr('');
    try { set(await uploadImage(blob)); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const saveLink = () => {
    const v = storedImage(link);
    if (!v) { setErr('Cần một link bắt đầu bằng https://'); return; }
    set(v);
    setLinkOpen(false);
    setLink('');
  };
  const onDrop = (e) => {
    setOver(false);
    if (!editable) return;
    const f = imageFromTransfer(e.dataTransfer);
    const l = f ? '' : linkFromTransfer(e.dataTransfer);
    if (!f && !l) return;
    e.preventDefault();
    if (f) upload(f); else set(storedImage(l) || l);
  };

  const onPaste = (e) => {
    if (!editable || busy) return;
    const f = imageFromTransfer(e.clipboardData);
    if (!f) return;   // text: pasted as usual
    e.preventDefault();
    upload(f);
  };

  return (
    <div className={'img-field' + (over ? ' over' : '')}
      onPaste={onPaste}
      onDragOver={(e) => { if (editable && [...(e.dataTransfer?.types || [])].some((t) => t === 'Files' || t === 'text/uri-list')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}>
      {children}
      {!editable && !card.img ? null : card.img ? (
        <div className="img-field-cur">
          <QImage value={card.img} />
          {editable && <button className="btn sm" type="button" onClick={() => set('')} aria-label={'Bỏ ảnh của ' + label}>Bỏ ảnh</button>}
        </div>
      ) : (
        <div className="img-field-tools">
          <button className="btn sm" type="button" disabled={busy} onClick={() => fileRef.current?.click()}
            title="Chọn ảnh, hoặc dán ảnh (Ctrl+V) vào ô câu hỏi, hoặc kéo thả ảnh vào đây">
            {busy ? 'Đang tải ảnh…' : '+ Ảnh'}
          </button>
          <button className="btn sm ghost" type="button" disabled={busy} onClick={() => setLinkOpen((x) => !x)}>Link ảnh</button>
        </div>
      )}
      {linkOpen && !card.img && (
        <div className="img-field-link">
          <input type="url" placeholder="https://…/anh.png" value={link} autoFocus aria-label={'Link ảnh của ' + label}
            onChange={(e) => setLink(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveLink(); } if (e.key === 'Escape') { e.stopPropagation(); setLinkOpen(false); } }} />
          <button className="btn sm" type="button" disabled={!isLink(link)} onClick={saveLink}>Dùng link</button>
        </div>
      )}
      {err && <p className="status err" role="alert" style={{ margin: 0 }}>{err}</p>}
      <input ref={fileRef} type="file" accept={ACCEPT} hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f); }} />
    </div>
  );
}
