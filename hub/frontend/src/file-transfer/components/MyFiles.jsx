import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { downloadUrl, shareLink, viewUrl } from '../cloud.js';
import { fmtBytes, fmtDateTime, namePasted } from '../format.js';
import { MAX_NOTE, Notes } from '../notes.js';
import RetentionPicker from './RetentionPicker.jsx';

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
  const [jobs, setJobs] = useState([]);              // background jobs of Edit file not done yet / failed
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState(null);
  const [text, setText] = useState('');
  const [retention, setRetention] = useState(DEFAULT);
  const [busy, setBusy] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [extending, setExtending] = useState(null);   // { key, minutes }
  const [preview, setPreview] = useState(null);       // file being previewed
  const [over, setOver] = useState(false);            // files dragged over the drop zone
  const inputRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const [n, f, j] = await Promise.all([notesApi.list(), cloud ? cloud.list() : Promise.resolve(null),
        cloud ? cloud.jobs().catch(() => []) : Promise.resolve([])]);
      setNotes(n);
      setJobs((j || []).filter((x) => x.status !== 'DONE'));
      if (f) { setFiles(f.items); setUsage({ used: f.usedBytes, quota: f.quotaBytes }); }
      setError(null);
    } catch (e) {
      setError(e.message);
    }
  }, [notesApi, cloud]);

  // Every 30 s (5 s while a background job runs), when the tab comes back, and a countdown redraw
  const running = jobs.some((j) => j.status === 'QUEUED' || j.status === 'RUNNING');
  useEffect(() => {
    refresh();
    const r = setInterval(refresh, running ? 5_000 : 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(r);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh, running]);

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

  // Ctrl+V anywhere on the page uploads copied images / files. Plain text pastes are left alone (e.g. into the note box).
  const uploadRef = useRef(uploadFiles);
  uploadRef.current = uploadFiles;
  const pasteReady = useRef(false);
  pasteReady.current = !!cloud && !!retention;
  useEffect(() => {
    const onPaste = (e) => {
      const pasted = [...(e.clipboardData?.files || [])];
      if (!pasted.length) return;
      // Copying from Word / a web page gives text plus a picture of it: in a text box, paste the text as usual
      const t = e.target;
      if (t instanceof Element && t.closest('textarea, input, [contenteditable]') && e.clipboardData.types.includes('text/plain')) return;
      e.preventDefault();
      if (!pasteReady.current) { setError('Chọn thời gian tự xoá trước khi dán ảnh.'); return; }
      uploadRef.current(namePasted(pasted));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, []);

  // Button for phones (no Ctrl+V): reads images from the clipboard; the browser may ask for permission first
  const canRead = typeof navigator !== 'undefined' && !!navigator.clipboard?.read;
  const pasteFromClipboard = async () => {
    try {
      const found = [];
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith('image/'));
        if (type) found.push(new File([await item.getType(type)], '', { type }));
      }
      if (!found.length) { setError('Bộ nhớ tạm không có ảnh. Hãy copy một ảnh rồi bấm lại.'); return; }
      uploadFiles(namePasted(found));
    } catch (e) {
      setError(e.name === 'NotAllowedError'
        ? 'Trình duyệt chưa cho đọc bộ nhớ tạm. Hãy cho phép, hoặc bấm Ctrl+V trên trang.'
        : 'Không đọc được bộ nhớ tạm: ' + e.message);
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
      <section className="my-new" aria-labelledby="my-new-h">
        <div className="my-new-head">
          <h2 id="my-new-h">Lưu mới</h2>
          {usage && (
            <span className="my-usage" title="Dung lượng file đang lưu">
              <span className="my-usage-bar"><i style={{ width: `${usage.quota ? Math.min(100, (usage.used / usage.quota) * 100) : 0}%` }} /></span>
              {fmtBytes(usage.used)} / {fmtBytes(usage.quota)}
            </span>
          )}
        </div>

        {/* One retention time for both the text and the files below */}
        <div className="my-retention">
          <span className="text-lbl">Tự xoá sau</span>
          <RetentionPicker value={retention} onChange={setRetention} maxMinutes={max} />
        </div>

        <div className="my-compose">
          <textarea
            id="myText"
            aria-label="Text"
            rows={3}
            maxLength={MAX_NOTE}
            placeholder="Ghi chú, link, mật khẩu Wi-Fi…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); saveText(); } }}
          />
          <div className="my-compose-foot">
            <span className="hint">Ctrl+Enter để lưu</span>
            <button type="button" className="btn small" disabled={!text.trim() || !retention || busy} onClick={saveText}>
              {busy ? 'Đang lưu…' : 'Lưu text'}
            </button>
          </div>
        </div>

        {cloud && (
          // Click to pick, or drop files here
          <label
            className={'drop my-drop' + (over ? ' over' : '') + (retention ? '' : ' off')}
            onDragEnter={(e) => { e.preventDefault(); setOver(true); }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
            onDrop={(e) => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) uploadFiles(e.dataTransfer.files); }}
          >
            <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 16V4" />
              <path d="m7 9 5-5 5 5" />
              <path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
            </svg>
            <span className="my-drop-txt"><strong>Kéo thả file vào đây</strong><span>hoặc bấm để chọn, được nhiều file</span></span>
            <input ref={inputRef} type="file" multiple disabled={!retention}
              onChange={(e) => { uploadFiles(e.target.files); e.target.value = ''; }} />
          </label>
        )}
        {cloud && (
          <div className="my-paste">
            <span className="hint">Hoặc bấm <kbd>Ctrl</kbd>+<kbd>V</kbd> để tải lên ảnh vừa copy</span>
            {canRead && <button type="button" className="link-btn" disabled={!retention} onClick={pasteFromClipboard}>Dán ảnh từ bộ nhớ</button>}
          </div>
        )}
        {!cloud && <p className="hint">Kho lưu file (Cloudflare R2) chưa được bật trên máy chủ.</p>}

        <p className="hint my-foot">
          Máy nào đăng nhập cùng tài khoản cũng thấy. Mã hoá khi truyền (HTTPS), không mã hoá đầu-cuối như khi gửi giữa hai máy.
        </p>
      </section>

      <section className="my-list" aria-labelledby="my-list-h">
        <div className="my-list-head">
          <h2 id="my-list-h">Đã lưu {items.length ? <span className="count">{items.length}</span> : null}</h2>
          <button type="button" className="link-btn" onClick={refresh}>Làm mới</button>
        </div>
        {error && <p className="err">{error}</p>}

        {uploads.map((u) => (
          <article key={u.key} className={'my-item ' + u.status}>
            <div className="my-thumb icon" aria-hidden="true">{u.status === 'uploading' ? '↑' : '!'}</div>
            <div className="my-main">
              <span className="fname" title={u.name}>{u.name}</span>
              <span className="my-meta">
                {u.status === 'uploading' ? `Đang tải lên ${Math.floor((u.done / Math.max(1, u.size)) * 100)}% · ` : ''}{fmtBytes(u.size)}
              </span>
              {u.status === 'uploading'
                ? <div className="bar"><i style={{ width: `${(u.done / Math.max(1, u.size)) * 100}%` }} /></div>
                : <span className="err small">{u.error}</span>}
            </div>
            <div className="my-actions-col">
              {u.status === 'uploading'
                ? <button type="button" className="btn small ghost" onClick={() => u.controller.abort()}>Huỷ</button>
                : <button type="button" className="btn small ghost" aria-label="Bỏ" onClick={() => setUploads((x) => x.filter((y) => y.key !== u.key))}>Bỏ</button>}
            </div>
          </article>
        ))}

        {jobs.map((j) => {
          const active = j.status === 'QUEUED' || j.status === 'RUNNING';
          return (
            <article key={'j' + j.id} className={'my-item job ' + (active ? 'uploading' : 'failed')}>
              <div className="my-thumb icon" aria-hidden="true">{active ? '⋯' : '!'}</div>
              <div className="my-main">
                <span className="fname" title={j.name}>{j.name}</span>
                <span className="my-meta">
                  {j.tool} · {fmtBytes(j.inputBytes)} gửi lên ·{' '}
                  {j.status === 'RUNNING' ? 'đang xử lý trên máy chủ…'
                    : j.status === 'QUEUED' ? `đang chờ${j.waiting ? ` (${j.waiting} việc phía trước)` : ''}…`
                      : `lỗi lúc ${fmtDateTime(j.finishedAt)}`}
                </span>
                {active
                  ? <div className="bar indeterminate"><i /></div>
                  : <span className="err small">{j.error}</span>}
              </div>
              <div className="my-actions-col">
                <button type="button" className="btn small ghost" title={active ? 'Huỷ việc này (không lưu kết quả)' : 'Bỏ khỏi danh sách'}
                  onClick={() => act(() => cloud.dismissJob(j.id))}>{active ? 'Huỷ' : 'Bỏ'}</button>
              </div>
            </article>
          );
        })}

        {loading && !items.length && <p className="muted">Đang tải…</p>}
        {!loading && !items.length && !uploads.length && !jobs.length && <p className="empty">Chưa lưu gì. Text và file bạn lưu sẽ hiện ở đây trên mọi máy của bạn.</p>}

        {items.map((it) => {
          const exp = it.kind === 'text' ? it.n.expiresAt : it.f.expiresAt;
          const minutes = it.kind === 'text' ? it.n.retentionMinutes : it.f.retentionMinutes;
          const ready = it.kind === 'file' && it.f.status === 'READY';
          return (
            <article key={it.key} className={'my-item ' + it.kind}>
              {it.kind === 'file' && <Thumb f={it.f} onOpen={() => setPreview(it.f)} />}
              <div className="my-main">
                {it.kind === 'text'
                  ? <pre className="my-text">{it.n.text}</pre>
                  : (
                    <button type="button" className="fname link-like" title={it.f.name} disabled={!ready || !previewKind(it.f)}
                      onClick={() => setPreview(it.f)}>{it.f.name}</button>
                  )}
                {it.kind === 'file' && (
                  <span className="my-meta">
                    {fmtBytes(it.f.size)}{it.f.downloadCount ? ` · ${it.f.downloadCount} lượt tải` : ''}
                  </span>
                )}
                {it.kind === 'file' && it.f.status === 'UPLOADING'
                  ? <span className="my-exp">đang tải lên…</span>
                  : <Countdown iso={exp} />}
              </div>
              <div className="my-actions-col icons">
                {it.kind === 'text' && <CopyIconButton text={it.n.text} label="Chép" icon="copy" />}
                {it.kind === 'text' && <OpenTabButton text={it.n.text} />}
                {ready && (
                  <a className="btn icon ghost" href={downloadUrl(it.f.shareToken)} title="Tải về" aria-label="Tải về">
                    <Icon name="download" />
                  </a>
                )}
                {ready && <CopyIconButton text={shareLink(it.f.shareToken)} label="Chép link" icon="link" />}
                <button type="button" className={'btn icon ghost' + (extending?.key === it.key ? ' on' : '')}
                  title="Gia hạn" aria-label="Gia hạn" aria-expanded={extending?.key === it.key}
                  onClick={() => setExtending(extending?.key === it.key ? null : { key: it.key, minutes: minutes || DEFAULT })}>
                  <Icon name="clock" />
                </button>
                <button type="button" className="btn icon ghost danger" title="Xoá" aria-label="Xoá"
                  onClick={() => act(() => (it.kind === 'text' ? notesApi.remove(it.n.id) : cloud.remove(it.f.id)))}>
                  <Icon name="trash" />
                </button>
              </div>
              {extending?.key === it.key && (
                <div className="extend my-extend">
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
      {preview && <Preview f={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

const ICON_PATHS = {
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  download: <><path d="M12 4v11" /><path d="m7 10 5 5 5-5" /><path d="M5 20h14" /></>,
  clock: <><circle cx="12" cy="13" r="8" /><path d="M12 9v4l2.5 2.5" /><path d="M10 2h4" /></>,
  trash: <><path d="M4 7h16" /><path d="M10 11v6M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4h6v3" /></>,
  check: <path d="m5 12 5 5 9-10" />,
  external: <><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M19 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h4" /></>,
};

/**
 * Where a saved text goes when "pasted" into a new tab's address bar: a link (with or without https://) opens as is,
 * any other text is searched for (Google).
 */
function textToUrl(text) {
  const t = text.trim();
  if (/^https?:\/\/\S+$/i.test(t)) return { url: t, link: true };
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#]\S*)?$/i.test(t)) return { url: 'https://' + t, link: true };
  return { url: 'https://www.google.com/search?q=' + encodeURIComponent(t), link: false };
}

/** Opens the text in a new tab, as if pasted into its address bar. */
function OpenTabButton({ text }) {
  const { url, link } = textToUrl(text);
  const label = link ? 'Mở link trong tab mới' : 'Tìm trên Google trong tab mới';
  return (
    <a className="btn icon ghost" href={url} target="_blank" rel="noopener noreferrer" title={label} aria-label={label}>
      <Icon name="external" />
    </a>
  );
}

function Icon({ name }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICON_PATHS[name]}</svg>
  );
}

/** Icon-only copy button: shows a check for a moment after copying. */
function CopyIconButton({ text, label, icon }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={'btn icon ghost' + (done ? ' ok' : '')} title={done ? 'Đã chép' : label} aria-label={done ? 'Đã chép' : label}
      onClick={async () => {
        try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1800); } catch { /* blocked */ }
      }}>
      <Icon name={done ? 'check' : icon} />
    </button>
  );
}

/** What kind of preview a stored file gets (null = none, only download). */
function previewKind(f) {
  const t = (f.type || '').toLowerCase();
  if (/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(t)) return 'image';
  if (/^video\/(mp4|webm|ogg|quicktime)$/.test(t)) return 'video';
  if (t.startsWith('audio/')) return 'audio';
  if (t === 'application/pdf') return 'pdf';
  if (t === 'text/plain') return 'text';
  return null;
}

const EXT_LABEL = { pdf: 'PDF', audio: '♪', text: 'TXT' };

/** Small preview square: the picture itself, a video's first frame, or a type label. Click = full preview. */
function Thumb({ f, onOpen }) {
  const kind = f.status === 'READY' ? previewKind(f) : null;
  const [broken, setBroken] = useState(false);
  if (!kind || broken) {
    const ext = (f.name.split('.').pop() || 'FILE').slice(0, 4).toUpperCase();
    return <div className="my-thumb icon" aria-hidden="true">{EXT_LABEL[kind] || ext}</div>;
  }
  return (
    <button type="button" className="my-thumb" title="Xem nhanh" onClick={onOpen}>
      {kind === 'image' && <img src={viewUrl(f.shareToken)} alt="" loading="lazy" onError={() => setBroken(true)} />}
      {kind === 'video' && (
        <>
          <video src={viewUrl(f.shareToken) + '#t=0.5'} preload="metadata" muted playsInline onError={() => setBroken(true)} />
          <span className="play" aria-hidden="true">▶</span>
        </>
      )}
      {(kind === 'audio' || kind === 'pdf' || kind === 'text') && <span className="lbl">{EXT_LABEL[kind]}</span>}
    </button>
  );
}

/** Full preview of a stored file: picture, video, audio, PDF or text, straight from R2. */
function Preview({ f, onClose }) {
  const ref = useRef(null);
  const [text, setText] = useState(null);
  const kind = previewKind(f);
  const url = viewUrl(f.shareToken);
  useEffect(() => { ref.current?.showModal(); }, []);
  useEffect(() => {
    if (kind !== 'text') return;
    fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error(r.status)))).then(setText, () => setText('Không đọc được file.'));
  }, [kind, url]);
  let body;
  if (kind === 'image') body = <img src={url} alt={f.name} />;
  else if (kind === 'video') body = <video src={url} controls autoPlay playsInline />;
  else if (kind === 'audio') body = <audio src={url} controls autoPlay />;
  else if (kind === 'pdf') body = <iframe src={url} title={f.name} />;
  else body = <pre className="preview-text">{text ?? 'Đang tải…'}</pre>;
  return (
    <dialog ref={ref} className="preview" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current.close(); }}>
      <div className="preview-head">
        <span className="fname" title={f.name}>{f.name}</span>
        <span className="fsize">{fmtBytes(f.size)}</span>
        <a className="btn small ghost" href={downloadUrl(f.shareToken)}>Tải về</a>
        <button type="button" className="link-btn" aria-label="Đóng" onClick={() => ref.current?.close()}>✕</button>
      </div>
      <div className="preview-body">{body}</div>
    </dialog>
  );
}

/** "còn 4:59" / "còn 2 giờ 03:15" / "còn 6 ngày 04:10:09", ticking every second; amber under 2 min, red when expired. */
function Countdown({ iso }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  if (!iso) return null;
  const end = new Date(iso).getTime();
  const left = Math.max(0, Math.floor((end - now) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  const sec = left % 60;
  let txt;
  if (left === 0) txt = 'đã hết hạn';
  else if (d > 0) txt = `còn ${d} ngày ${pad(h)}:${pad(m)}:${pad(sec)}`;
  else if (h > 0) txt = `còn ${h} giờ ${pad(m)}:${pad(sec)}`;
  else txt = `còn ${m}:${pad(sec)}`;
  const cls = left === 0 ? ' gone' : left < 120 ? ' soon' : '';
  return (
    <span className={'my-exp' + cls}>
      <span className="dot" aria-hidden="true" />{txt}
      <span className="at">· hết hạn {fmtDateTime(iso)}</span>
    </span>
  );
}
