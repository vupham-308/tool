import { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl;

const FIRST = 8;      // pages shown before "Xem tất cả"
const THUMB_W = 110;  // css px

/** One page thumbnail, rendered in the browser (the file is not sent anywhere) once it scrolls into view. */
function Thumb({ doc, n }) {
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
        const vp1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: (THUMB_W * Math.min(2, window.devicePixelRatio || 1)) / vp1.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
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
    const io = new IntersectionObserver((es) => {
      if (es.some((x) => x.isIntersecting)) { io.disconnect(); draw(); }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => { gone = true; io.disconnect(); task?.cancel(); };
  }, [doc, n]);

  return (
    <li className={'pp-page ' + state}>
      <div className="pp-sheet" ref={box}>{state === 'fail' && <span>Lỗi</span>}</div>
      <span className="pp-n">{n}</span>
    </li>
  );
}

/** Page thumbnails of one PDF: the first pages, "Xem tất cả N trang" shows the rest. */
export default function PagePreview({ file }) {
  const [doc, setDoc] = useState(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);

  useEffect(() => {
    let task = null;
    let gone = false;
    setDoc(null);
    setErr('');
    file.arrayBuffer().then((buf) => {
      if (gone) return;
      task = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
      return task.promise.then((d) => { if (!gone) setDoc(d); });
    }).catch((e) => {
      if (gone) return;
      setErr(e?.name === 'PasswordException' ? 'File có mật khẩu, không xem trước được.' : 'Không đọc được file này để xem trước.');
    });
    return () => { gone = true; task?.destroy(); }; // frees the worker's copy of the file
  }, [file]);

  if (err) return <p className="pp-note">{err}</p>;
  if (!doc) return <p className="pp-note">Đang đọc file…</p>;

  const total = doc.numPages;
  const shown = all ? total : Math.min(FIRST, total);
  return (
    <div className="pp">
      <ol className="pp-pages">
        {Array.from({ length: shown }, (_, i) => <Thumb key={i} doc={doc} n={i + 1} />)}
      </ol>
      {total > FIRST && (
        <button type="button" className="pp-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
          {all ? 'Thu gọn' : `Xem tất cả ${total} trang`}
        </button>
      )}
    </div>
  );
}
