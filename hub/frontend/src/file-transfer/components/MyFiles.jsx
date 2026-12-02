import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadUrl, shareLink } from '../cloud.js';
import { fmtBytes, fmtDateTime, fmtRemaining } from '../format.js';
import { MAX_NOTE, Notes } from '../notes.js';
import RetentionPicker from './RetentionPicker.jsx';
import { CopyButton } from './StoragePanel.jsx';

/**
 * "My file": text and files kept on the account for a chosen time (default 5 minutes). Every device signed in to the
 * same account sees them (plain HTTPS requests: no session, code or WebSocket). Verified accounts only.
 * Left: save new text / files. Right: everything saved, newest first, in one list.
 */
export default function MyFiles({ session, config }) {
  const auth = session.auth;
  const [, redraw] = useState(0);
  useEffect(() => auth?.subscribe(() => redraw((x) => x + 1)), [auth]);

  if (!auth?.enabled) return <p className="muted">Máy chủ chưa bật đăng nhập nên chưa dùng được My file.</p>;
  if (!auth.user) {
    return (
      <section className="myfiles-msg">
        <h2>My file</h2>
        <p className="muted">
          Đăng nhập tài khoản đã xác minh để lưu text và file lên tài khoản: mọi máy đăng nhập cùng tài khoản đều thấy,
          không cần quét mã hay tạo phiên.
        </p>
        <button type="button" className="btn" onClick={() => document.querySelector('tb-topbar .tb-signin')?.click()}>Đăng nhập</button>
      </section>
    );
  }
  if (!auth.verified) {
    return (
      <section className="myfiles-msg">
        <h2>My file</h2>
        <p className="muted">
          My file chỉ dành cho tài khoản đã xác minh. Nhờ quản trị viên xác minh tài khoản để lưu text và file lên tài khoản.
          Bạn vẫn gửi được text và file giữa hai máy ở tab “Gửi giữa hai máy”.
        </p>
      </section>
    );
  }
  return <MyFilesBody key={auth.user.id} auth={auth} cloud={session.canUseCloud ? session.cloud : null} config={config} />;
}

function MyFilesBody({ auth, cloud, config }) {
  const notesApi = useMemo(() => new Notes(auth), [auth]);
  const max = config.storage?.maxRetentionMinutes || 90 * 1440;
  const DEFAULT = Math.min(5, max);   // default 5 minutes; a longer time has to be picked each time

  const [notes, setNotes] = useState(null);
  const [files, setFiles] = useState(null);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [retention, setRetention] = useState(DEFAULT);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [extending, setExtending] = useState(null);   // { key, minutes }
  const [, tick] = useState(0);
  const inputRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const [n, f] = await Promise.all([notesApi.list(), cloud ? cloud.list() : Promise.resolve(null)]);
      setNotes(n);
      if (f) { setFiles(f.items); setUsage({ used: f.usedBytes, quota: f.quotaBytes }); }
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [notesApi, cloud]);

  // Every 30 s, when the tab comes back, and a countdown redraw
  useEffect(() => {
    refresh();
    const r = setInterval(refresh, 30_000);
    const t = setInterval(() => tick((x) => x + 1), 15_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(r); clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  const saveText = async () => {
    if (!text.trim() || busy || !retention) return;
    setBusy(true);
    try {
      await notesApi.create(text, retention);
      setText('');
      setRetention(DEFAULT);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const uploadFiles = async (list) => {
    if (!cloud || !retention) return;
    const minutes = retention;
    setRetention(DEFAULT);
    setError(null);
    for (const file of [...list]) {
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
    try { await fn(); await refresh(); } catch (e) { setError(e.message); }
  };

  // One list, newest first
  const items = [
    ...(notes || []).map((n) => ({ kind: 'text', key: 'n' + n.id, at: n.createdAt, n })),
    ...(files || []).filter((f) => f.status !== 'DELETED').map((f) => ({ kind: 'file', key: 'f' + f.id, at: f.createdAt, f })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const loading = notes === null || (cloud && files === null);

  return (
    <div className="myfiles">
      <section className="my-new">
        <h2>Lưu mới</h2>
        <p className="muted">Lưu lên tài khoản: máy khác đăng nhập cùng tài khoản mở tab này là thấy. Hết thời gian lưu thì tự xoá.</p>

        <div className="my-block">
          <label className="text-lbl" htmlFor="myText">Text</label>
          <textarea
            id="myText"
            className="note-input"
            rows={3}
            maxLength={MAX_NOTE}
            placeholder="Ghi chú, link, mật khẩu Wi-Fi… (Ctrl+Enter để lưu)"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveText(); } }}
          />
        </div>

        <div className="my-block">
          <span className="text-lbl">Thời gian lưu</span>
          <RetentionPicker value={retention} onChange={setRetention} maxMinutes={max} />
        </div>

        <div className="my-actions">
          <button type="button" className="btn" disabled={!text.trim() || !retention || busy} onClick={saveText}>
            {busy ? 'Đang lưu…' : 'Lưu text'}
          </button>
          {cloud ? (
            <>
              <button type="button" className="btn ghost" disabled={!retention} onClick={() => inputRef.current?.click()}>Chọn file để lưu</button>
              <input ref={inputRef} type="file" multiple hidden onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }} />
            </>
          ) : <span className="hint">Kho lưu file (Cloudflare R2) chưa được bật trên máy chủ.</span>}
        </div>
        {usage && (
          <div className="meter small-meter" title="Dung lượng file đang lưu">
            <div className="meter-bar"><i style={{ width: `${usage.quota ? Math.min(100, (usage.used / usage.quota) * 100) : 0}%` }} /></div>
            <span>{fmtBytes(usage.used)} / {fmtBytes(usage.quota)}</span>
          </div>
        )}
        <p className="hint">Text và file lưu trên máy chủ được mã hoá khi truyền (HTTPS), không mã hoá đầu-cuối như khi gửi giữa hai máy.</p>
      </section>

      <section className="my-list" aria-labelledby="my-list-h">
        <div className="xfers-head">
          <h2 id="my-list-h">Đã lưu {items.length ? <span className="muted">({items.length})</span> : null}</h2>
          <button type="button" className="link-btn" onClick={refresh}>Làm mới</button>
        </div>
        {error && <p className="err">{error}</p>}

        {uploads.map((u) => (
          <article key={u.key} className={'my-item file ' + u.status}>
            <div className="my-item-head">
              <span className="my-type">FILE</span>
              <span className="fname" title={u.name}>{u.name}</span>
              <span className="fsize">{u.status === 'uploading' ? `${Math.floor((u.done / Math.max(1, u.size)) * 100)}% · ` : ''}{fmtBytes(u.size)}</span>
              {u.status === 'uploading'
                ? <button type="button" className="link-btn" onClick={() => u.controller.abort()}>Huỷ</button>
                : <span className="err">{u.error}</span>}
            </div>
            {u.status === 'uploading' && <div className="bar"><i style={{ width: `${(u.done / Math.max(1, u.size)) * 100}%` }} /></div>}
          </article>
        ))}

        {loading && !items.length && <p className="muted">Đang tải…</p>}
        {!loading && !items.length && !uploads.length && <p className="empty">Chưa lưu gì. Text và file bạn lưu sẽ hiện ở đây trên mọi máy của bạn.</p>}

        {items.map((it) => {
          const exp = it.kind === 'text' ? it.n.expiresAt : it.f.expiresAt;
          const minutes = it.kind === 'text' ? it.n.retentionMinutes : it.f.retentionMinutes;
          const soon = exp && new Date(exp).getTime() - Date.now() < 2 * 60000;
          return (
            <article key={it.key} className={'my-item ' + it.kind}>
              {it.kind === 'text' ? (
                <pre className="text-body">{it.n.text}</pre>
              ) : (
                <div className="my-item-head">
                  <span className="my-type">FILE</span>
                  <span className="fname" title={it.f.name}>{it.f.name}</span>
                  <span className="fsize">{fmtBytes(it.f.size)}{it.f.downloadCount ? ` · ${it.f.downloadCount} lượt tải` : ''}</span>
                </div>
              )}
              <div className="note-foot">
                <span className={'fmeta' + (soon ? ' soon' : '')} title={exp ? 'Hết hạn lúc ' + fmtDateTime(exp) : ''}>
                  {it.kind === 'text' ? 'Text' : 'File'} · lưu lúc {fmtDateTime(it.at)}
                  {it.kind === 'file' && it.f.status === 'UPLOADING' ? ' · đang tải lên…' : exp ? ' · hết hạn: ' + fmtRemaining(exp) : ''}
                </span>
                <span className="actions">
                  {it.kind === 'text' && <CopyButton text={it.n.text} label="Chép" />}
                  {it.kind === 'file' && it.f.status === 'READY' && (
                    <>
                      <a className="btn small ghost" href={downloadUrl(it.f.shareToken)}>Tải về</a>
                      <CopyButton text={shareLink(it.f.shareToken)} />
                    </>
                  )}
                  <button type="button" className="btn small ghost"
                    onClick={() => setExtending(extending?.key === it.key ? null : { key: it.key, minutes: minutes || DEFAULT })}>Gia hạn</button>
                  <button type="button" className="btn small ghost danger"
                    onClick={() => act(() => (it.kind === 'text' ? notesApi.remove(it.n.id) : cloud.remove(it.f.id)))}>Xoá</button>
                </span>
              </div>
              {extending?.key === it.key && (
                <div className="extend">
                  <span className="muted">Lưu thêm kể từ bây giờ:</span>
                  <RetentionPicker value={extending.minutes} onChange={(m) => setExtending({ key: it.key, minutes: m })} maxMinutes={max} />
                  <button type="button" className="btn small" disabled={!extending.minutes}
                    onClick={() => act(async () => {
                      if (it.kind === 'text') await notesApi.extend(it.n.id, extending.minutes);
                      else await cloud.extend(it.f.id, extending.minutes);
                      setExtending(null);
                    })}>Lưu</button>
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
