import { useCallback, useEffect, useRef, useState } from 'react';
import { shareLink } from '../cloud.js';
import { fmtBytes, fmtDateTime, fmtRemaining } from '../format.js';
import RetentionPicker from './RetentionPicker.jsx';

function CopyButton({ text, label = 'Chép link' }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className="btn small ghost" onClick={async () => {
      try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* blocked */ }
    }}>{done ? 'Đã chép ✓' : label}</button>
  );
}

/** R2 storage (verified accounts only): upload with a chosen retention, share links, extend, delete. */
export default function StoragePanel({ cloud, config, title = 'Kho lưu trữ' }) {
  const max = config.storage.maxRetentionMinutes;
  // Default 5 minutes; a longer time has to be picked each time
  const DEFAULT = Math.min(5, max);
  const [retention, setRetention] = useState(DEFAULT);
  const [list, setList] = useState(null);
  const [error, setError] = useState(null);
  const [uploads, setUploads] = useState([]);
  const [extending, setExtending] = useState(null); // { id, minutes }
  const [, tick] = useState(0);
  const inputRef = useRef(null);

  const refresh = useCallback(() => {
    cloud.list().then(setList).catch((e) => setError(e.message));
  }, [cloud]);

  useEffect(() => {
    refresh();
    const t = setInterval(() => { tick((x) => x + 1); }, 30_000);
    const r = setInterval(refresh, 60_000);
    return () => { clearInterval(t); clearInterval(r); };
  }, [refresh]);

  const upload = async (files) => {
    if (!retention) { setError('Chọn thời gian lưu trước.'); return; }
    setError(null);
    const minutes = retention;
    setRetention(DEFAULT);   // next upload starts again from 5 minutes
    for (const file of [...files]) {
      const entry = { key: `${file.name}-${Date.now()}`, name: file.name, size: file.size, done: 0, status: 'uploading', controller: new AbortController() };
      setUploads((u) => [entry, ...u]);
      const update = (patch) => setUploads((u) => u.map((x) => (x.key === entry.key ? { ...x, ...patch } : x)));
      try {
        await cloud.upload(file, {
          kind: 'KEEP', retentionMinutes: minutes, signal: entry.controller.signal,
          onProgress: (done) => update({ done }),
        });
        setUploads((u) => u.filter((x) => x.key !== entry.key));
        refresh();
      } catch (e) {
        update({ status: 'failed', error: e.name === 'AbortError' ? 'Đã huỷ.' : e.message });
      }
    }
  };

  const act = async (fn) => {
    setError(null);
    try { await fn(); refresh(); } catch (e) { setError(e.message); }
  };

  const used = list?.usedBytes ?? 0;
  const quota = list?.quotaBytes ?? config.storage.quotaBytes;
  const pct = quota ? Math.min(100, (used / quota) * 100) : 0;

  return (
    <section className="storage" aria-labelledby="storage-h">
      <div className="storage-head">
        <h2 id="storage-h">{title}</h2>
        <div className="meter small-meter" title="Dung lượng đang lưu">
          <div className="meter-bar"><i style={{ width: `${pct}%` }} /></div>
          <span>{fmtBytes(used)} / {fmtBytes(quota)}</span>
        </div>
      </div>
      <p className="muted">
        Tải file lên kho (Cloudflare R2) để chia sẻ bằng link, không cần máy kia đang mở. Hết thời gian lưu thì tự xoá.
        File trên kho được mã hoá khi truyền (HTTPS) nhưng không mã hoá đầu-cuối như khi gửi trực tiếp.
      </p>

      <div className="storage-upload">
        <span className="label">Thời gian lưu</span>
        <RetentionPicker value={retention} onChange={setRetention} maxMinutes={max} />
        <button type="button" className="btn" disabled={!retention} onClick={() => inputRef.current?.click()}>
          Chọn file để tải lên kho
        </button>
        <input ref={inputRef} type="file" multiple hidden onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
      </div>

      {error && <p className="err">{error}</p>}

      {uploads.map((u) => (
        <div key={u.key} className={'file-row ' + u.status}>
          <span className="fname" title={u.name}>{u.name}</span>
          <span className="fsize">
            {u.status === 'uploading' ? `${Math.floor((u.done / Math.max(1, u.size)) * 100)}% · ` : ''}{fmtBytes(u.size)}
          </span>
          {u.status === 'uploading'
            ? <button type="button" className="link-btn" onClick={() => u.controller.abort()}>Huỷ</button>
            : <span className="err">{u.error}</span>}
          {u.status === 'uploading' && (
            <div className="bar wide-bar"><i style={{ width: `${(u.done / Math.max(1, u.size)) * 100}%` }} /></div>
          )}
        </div>
      ))}

      {list && list.items.length === 0 && uploads.length === 0 && <p className="empty">Chưa có file nào trong kho.</p>}
      {list?.items.map((f) => (
        <div key={f.id} className="file-row">
          <span className="fname" title={f.name}>
            {f.name}
            {f.kind === 'TEMP' && <em className="badge">tạm</em>}
          </span>
          <span className="fsize">{fmtBytes(f.size)}</span>
          <span className="fmeta" title={`Hết hạn lúc ${fmtDateTime(f.expiresAt)}`}>
            {f.status === 'UPLOADING' ? 'đang tải lên…' : fmtRemaining(f.expiresAt)}
            {f.downloadCount ? ` · ${f.downloadCount} lượt tải` : ''}
          </span>
          {f.status === 'READY' && (
            <span className="actions">
              <CopyButton text={shareLink(f.shareToken)} />
              <button type="button" className="btn small ghost"
                onClick={() => setExtending(extending?.id === f.id ? null : { id: f.id, minutes: f.retentionMinutes || 1440 })}>
                Gia hạn
              </button>
              <button type="button" className="btn small ghost danger" onClick={() => act(() => cloud.remove(f.id))}>Xoá</button>
            </span>
          )}
          {extending?.id === f.id && (
            <div className="extend">
              <span className="muted">Lưu thêm kể từ bây giờ:</span>
              <RetentionPicker value={extending.minutes} onChange={(m) => setExtending({ id: f.id, minutes: m })} maxMinutes={max} />
              <button type="button" className="btn small" disabled={!extending.minutes}
                onClick={() => act(async () => { await cloud.extend(f.id, extending.minutes); setExtending(null); })}>
                Lưu
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}

export { CopyButton };
