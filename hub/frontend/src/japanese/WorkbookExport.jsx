import { useEffect, useRef, useState } from 'react';
import { course, media, mediaJson } from './api.js';
import { exportScopes, hasWrittenValue, workbookAssets, workbookSnapshot } from './workbookExport.js';
import { renderWorkbook, workbookImages, workbookPdf } from './workbookRender.js';

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a'); link.href = url; link.download = name;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function WorkbookExport({ lesson, scope: initialScope, user, onClose }) {
  const dialog = useRef(null);
  const alive = useRef(true);
  const [scope, setScope] = useState(initialScope);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const current = useRef(result); current.current = result;
  const [busy, setBusy] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [syncNote, setSyncNote] = useState('');
  const [previewUrls, setPreviewUrls] = useState([]);
  useEffect(() => {
    const urls = result?.pages.map((page) => URL.createObjectURL(page)) || [];
    setPreviewUrls(urls);
    return () => urls.forEach((url) => URL.revokeObjectURL(url));
  }, [result]);
  useEffect(() => {
    alive.current = true;
    dialog.current.showModal();
    return () => { alive.current = false; };
  }, []);
  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setBusy(true); setResult(null); setError(''); setSyncNote('');
    (async () => {
      const hon = course('honsatsu'), mon = course('mondai');
      if (user) {
        const sync = await Promise.allSettled([hon.syncProgress(), mon.syncProgress()]);
        if (live && sync.some((s) => s.status === 'rejected')) setSyncNote('Chưa đồng bộ được tài khoản. Bản xuất dùng bài làm đang lưu trên thiết bị này.');
      }
      if (!live) return;
      const saved = { honsatsu: hon.loadLesson(lesson.id), mondai: mon.loadLesson(lesson.id) };
      const needsMondai = scope !== 'practice' && [1, 2].some((no) =>
        Object.entries(saved.mondai[no]?.picks || {}).some(([key, row]) => key !== '_done' && Object.values(row || {}).some(hasWrittenValue)));
      const mondai = needsMondai ? await mediaJson(`mondai/${lesson.id}/lesson.json`) : null;
      const snapshot = workbookSnapshot(lesson, saved, scope, mondai);
      if (!live) return;
      const assets = workbookAssets(snapshot);
      const urls = assets.length ? await media(assets) : {};
      const pages = await renderWorkbook(snapshot, urls, { signal: controller.signal });
      if (live) setResult({ snapshot, pages });
    })().catch((e) => live && setError(e.message || 'Chưa tạo được bản xuất. Hãy thử lại.'))
      .finally(() => live && setBusy(false));
    return () => { live = false; controller.abort(); };
  }, [lesson, scope, user?.id, revision]);

  const download = async (format) => {
    const job = result;
    if (!job?.pages.length) return;
    setDownloading(true); setError('');
    try {
      const name = `bai-${lesson.id}-${scope === 'practice' ? 'luyen-tap' : scope === 'exercises' ? 'bai-tap' : 'bai-lam'}`;
      const file = format === 'pdf'
        ? { blob: await workbookPdf(job.pages, `Bài ${lesson.id} · ${exportScopes[scope]}`), extension: 'pdf' }
        : await workbookImages(job.pages, name);
      if (alive.current && current.current === job) saveFile(file.blob, `${name}.${file.extension}`);
    } catch (e) {
      if (alive.current) setError(e.message || 'Không tải được file. Hãy thử lại.');
    } finally { if (alive.current) setDownloading(false); }
  };

  return (
    <dialog ref={dialog} className="hon-export-dialog" aria-labelledby="hon-export-title" onClose={onClose}
      onClick={(e) => { if (e.target === e.currentTarget) dialog.current.close(); }}>
      <div className="hon-export-toolbar">
        <div>
          <h2 id="hon-export-title">Xuất bài làm · Bài {lesson.id}</h2>
          <p className="muted small">Đáp án vừa chỗ trống được điền ngay trên trang sách. Đáp án dài hoặc câu thiếu chỗ điền sẽ có dòng trả lời bên dưới. Luyện B giữ {lesson.workbook.pages.filter((page) => page.tab === 'practice').length} trang gốc.</p>
        </div>
        <button className="btn small ghost" onClick={() => dialog.current.close()}>Đóng ×</button>
        <label>Phần xuất{' '}
          <select aria-label="Phần xuất bài làm" value={scope} disabled={downloading} onChange={(e) => setScope(e.target.value)}>
            {Object.entries(exportScopes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <button className="btn small ghost" disabled={busy || downloading} onClick={() => setRevision((v) => v + 1)}>Cập nhật bài làm</button>
        <button className="btn" disabled={busy || downloading || !result?.pages.length} onClick={() => download('pdf')}>Tải PDF</button>
        <button className="btn ghost" disabled={busy || downloading || !result?.pages.length} onClick={() => download('png')}>Tải ảnh PNG</button>
        {result?.pages.length > 0 && <p className="muted small hon-export-count" role="status">
          {result.snapshot.itemCount} câu đã làm · {result.snapshot.answerCount} ô có đáp án · {result.pages.length} trang sách.
          {result.pages.length > 1 && ' Ảnh PNG được gộp trong một file ZIP.'}
        </p>}
      </div>
      {error && <p className="note bad" role="alert">{error} <button className="btn small ghost" onClick={() => setRevision((v) => v + 1)}>Thử lại</button></p>}
      {syncNote && <p className="note" role="status">{syncNote}</p>}
      {busy ? <p role="status">Đang dàn trang bài làm…</p> : downloading ? <p role="status">Đang tạo file tải xuống…</p> : null}
      {!busy && result && !result.snapshot.itemCount && result.pages.length > 0 && <p className="note">Chưa có câu trả lời đã nhập/chọn. Đây là bản xem trước với các ô trả lời để trống.</p>}
      <div className="hon-export-pages" aria-label="Xem trước bài làm">
        {previewUrls.map((url, i) => <img key={url} src={url} alt={`Trang ${i + 1} · Bài làm bài ${lesson.id}`} />)}
      </div>
    </dialog>
  );
}
