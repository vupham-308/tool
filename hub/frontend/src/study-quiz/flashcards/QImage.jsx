import { useEffect, useRef, useState } from 'react';
import { canAddImages, imageFromTransfer, isLink, linkFromTransfer, resolveImage, storedImage, uploadImage } from './images.js';

/**
 * The picture of a question. zoom: a click opens it full size (not inside the flip card, which is itself a button).
 * A picture that cannot be loaded shows a short note instead of a broken image.
 */
export function QImage({ value, zoom = true, className = '' }) {
  // https links load directly; uploaded pictures: their address is asked first (signed in)
  const [src, setSrc] = useState('');
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let live = true;
    setFailed(false);
    setSrc('');
    if (value) resolveImage(value).then((u) => { if (!live) return; if (u) setSrc(u); else setFailed(true); });
    return () => { live = false; };
  }, [value]);
  if (!value) return null;
  if (!src && !failed) return <span className={'q-img-wrap q-img-loading ' + className} aria-label="Đang tải ảnh" />;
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

/*
 * Ctrl+V of a picture (as in File transfer): one listener for the page, the picture goes to the question being edited
 * (the last question row clicked or focused). Copying from Word / a web page gives text plus a picture of it: in a
 * text box that pastes the text as usual; a screenshot (picture only) is added to the question.
 */
let activeField = null;   // { scope: Element, take(file) }
function onWindowPaste(e) {
  const f = activeField;
  if (!f || !f.scope.isConnected) return;
  const at = document.activeElement;
  if (at && at !== document.body && !f.scope.contains(at)) return;   // typing somewhere else on the page
  const file = imageFromTransfer(e.clipboardData);
  if (!file) return;
  const t = e.target;
  if (t instanceof Element && t.closest('textarea, input, [contenteditable]') && e.clipboardData.types.includes('text/plain')) return;
  e.preventDefault();
  f.take(file);
}
let listening = 0;
function listenPaste(on) {
  if (typeof window === 'undefined') return;
  if (on && listening++ === 0) window.addEventListener('paste', onWindowPaste);
  if (!on && --listening === 0) window.removeEventListener('paste', onWindowPaste);
}

/** Images on the clipboard (Paste button, for phones without Ctrl+V); the browser may ask for permission first. */
async function readClipboardImage() {
  if (!navigator.clipboard?.read) return null;
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find((t) => t.startsWith('image/'));
    if (type) return new File([await item.getType(type)], 'anh', { type });
  }
  return null;
}

/**
 * The question box (children) + its picture: paste a picture (Ctrl+V while editing this question, or the "Dán ảnh"
 * button), drop one, or enter an https link. card.img is changed in place, then onChange() runs (same "edit in place" style as the rows).
 * Adding a picture: verified accounts only. Others still see a picture already there and may remove it.
 */
export function ImageField({ card, editable, onChange, label = 'câu hỏi', children }) {
  const canAdd = editable && canAddImages();
  const wrapRef = useRef(null);
  const takeRef = useRef(null);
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
  takeRef.current = (file) => { if (!busy && !card.img) upload(file); };

  // This question becomes the target of Ctrl+V once its row is clicked or focused
  useEffect(() => {
    const el = wrapRef.current;
    if (!canAdd || !el) return undefined;
    const scope = el.closest('.row-card') || el.parentElement || el;
    const me = { scope, take: (file) => takeRef.current?.(file) };
    const activate = () => { activeField = me; };
    scope.addEventListener('focusin', activate);
    scope.addEventListener('pointerdown', activate);
    listenPaste(true);
    return () => {
      scope.removeEventListener('focusin', activate);
      scope.removeEventListener('pointerdown', activate);
      if (activeField === me) activeField = null;
      listenPaste(false);
    };
  }, [canAdd]);

  const pasteButton = async () => {
    setErr('');
    try {
      const f = await readClipboardImage();
      if (f) { upload(f); return; }
      setErr(navigator.clipboard?.read ? 'Bộ nhớ tạm không có ảnh. Copy hoặc chụp màn hình một ảnh rồi bấm lại.' : 'Nhấn Ctrl+V để dán ảnh vào câu này.');
    } catch {
      setErr('Trình duyệt chưa cho đọc bộ nhớ tạm: nhấn Ctrl+V để dán ảnh vào câu này.');
    }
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
    if (!canAdd) return;
    const f = imageFromTransfer(e.dataTransfer);
    const l = f ? '' : linkFromTransfer(e.dataTransfer);
    if (!f && !l) return;
    e.preventDefault();
    if (f) upload(f); else set(storedImage(l) || l);
  };

  return (
    <div ref={wrapRef} className={'img-field' + (over ? ' over' : '')}
      onDragOver={(e) => { if (canAdd && [...(e.dataTransfer?.types || [])].some((t) => t === 'Files' || t === 'text/uri-list')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}>
      {children}
      {!canAdd && !card.img ? null : card.img ? (
        <div className="img-field-cur">
          <QImage value={card.img} />
          {editable && <button className="btn sm" type="button" onClick={() => set('')} aria-label={'Bỏ ảnh của ' + label}>Bỏ ảnh</button>}
        </div>
      ) : (
        <div className="img-field-tools">
          <button className="btn sm" type="button" disabled={busy} onClick={pasteButton}
            title="Copy hoặc chụp màn hình một ảnh, rồi nhấn Ctrl+V khi đang sửa câu này (hoặc bấm nút này). Kéo thả ảnh vào đây cũng được.">
            {busy ? 'Đang tải ảnh…' : 'Dán ảnh'}
          </button>
          <button className="btn sm ghost" type="button" disabled={busy} onClick={() => setLinkOpen((x) => !x)}>Link ảnh</button>
          {!busy && <span className="img-field-hint">hoặc Ctrl+V</span>}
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
    </div>
  );
}
