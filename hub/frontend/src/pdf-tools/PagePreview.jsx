import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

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
 */
export function PageImage({ doc, n, width, height, rot = 0, lazy = true, className = 'pp-sheet' }) {
  const box = useRef(null);
  const [state, setState] = useState('wait'); // wait | done | fail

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
        const vp = page.getViewport({ scale: css * Math.min(2, window.devicePixelRatio || 1), rotation });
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

/** Page thumbnails of one PDF: one row (as many pages as fit), "Xem tất cả N trang" shows the rest. */
export default function PagePreview({ file }) {
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);
  const [cols, setCols] = useState(6);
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
  return (
    <div className="pp">
      <ol className="pp-pages" ref={list}>
        {Array.from({ length: shown }, (_, i) => (
          <li key={i} className="pp-page">
            <PageImage doc={doc} n={i + 1} width={110} />
            <span className="pp-n">{i + 1}</span>
          </li>
        ))}
      </ol>
      {total > cols && (
        <button type="button" className="pp-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? 'Thu gọn' : `Xem tất cả ${total} trang`}
        </button>
      )}
    </div>
  );
}
