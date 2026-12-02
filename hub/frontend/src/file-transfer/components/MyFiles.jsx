import { useCallback, useEffect, useMemo, useState } from 'react';
import { fmtDateTime, fmtRemaining } from '../format.js';
import { MAX_NOTE, Notes } from '../notes.js';
import RetentionPicker from './RetentionPicker.jsx';
import StoragePanel, { CopyButton } from './StoragePanel.jsx';

/**
 * "My file": text and files kept on the account for a chosen time. Every device signed in to the same account sees
 * them (plain HTTPS requests: no session, code or WebSocket). Text: any signed-in account. Files (R2): verified accounts.
 */
export default function MyFiles({ session, config }) {
  const auth = session.auth;
  const [, redraw] = useState(0);
  useEffect(() => auth?.subscribe(() => redraw((x) => x + 1)), [auth]);

  if (!auth?.enabled) return <p className="muted">Máy chủ chưa bật đăng nhập nên chưa dùng được My file.</p>;
  if (!auth.user) {
    return (
      <section className="myfiles empty-box">
        <h2>My file</h2>
        <p className="muted">
          Đăng nhập để lưu text và file lên tài khoản: mọi máy đăng nhập cùng tài khoản đều thấy, không cần quét mã hay tạo phiên.
        </p>
        <button type="button" className="btn" onClick={() => document.querySelector('tb-topbar .tb-signin')?.click()}>Đăng nhập</button>
      </section>
    );
  }
  return (
    <div className="myfiles">
      <NotesPanel key={auth.user.id} auth={auth} config={config} />
      {session.canUseCloud
        ? <StoragePanel cloud={session.cloud} config={config} title="File" />
        : (
          <section className="storage">
            <h2>File</h2>
            <p className="muted">
              {config.storage?.enabled
                ? 'Lưu file lên kho (Cloudflare R2) cần tài khoản đã xác minh. Nhờ quản trị viên xác minh tài khoản để dùng.'
                : 'Kho lưu file (Cloudflare R2) chưa được bật trên máy chủ.'}
            </p>
          </section>
        )}
    </div>
  );
}

/** Text notes: write, keep for a chosen time, copy on another device. Refreshed every 30 s and when the tab comes back. */
function NotesPanel({ auth, config }) {
  const api = useMemo(() => new Notes(auth), [auth]);
  const max = config.storage?.maxRetentionMinutes || 90 * 1440;
  const [list, setList] = useState(null);
  const [text, setText] = useState('');
  // Default 5 minutes; a longer time has to be picked each time
  const DEFAULT = Math.min(5, max);
  const [retention, setRetention] = useState(DEFAULT);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [extending, setExtending] = useState(null);   // { id, minutes }

  const refresh = useCallback(() => api.list().then((l) => { setList(l); setError(null); }, (e) => setError(e.message)), [api]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 30_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('focus', refresh); };
  }, [refresh]);

  const save = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await api.create(text, retention);
      setText('');
      setRetention(DEFAULT);
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const act = async (fn) => {
    try { await fn(); await refresh(); } catch (e) { setError(e.message); }
  };

  return (
    <section className="storage notes" aria-labelledby="notes-h">
      <div className="storage-head">
        <h2 id="notes-h">Text</h2>
        <button type="button" className="link-btn" onClick={refresh}>Làm mới</button>
      </div>
      <p className="muted">Lưu ghi chú, link, mật khẩu Wi-Fi… lên tài khoản. Máy khác đăng nhập cùng tài khoản mở trang này là thấy.</p>
      <textarea
        className="note-input"
        rows={3}
        maxLength={MAX_NOTE}
        placeholder="Nhập hoặc dán text (Ctrl+Enter để lưu)"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } }}
      />
      <div className="storage-upload">
        <span className="label">Thời gian lưu</span>
        <RetentionPicker value={retention} onChange={setRetention} maxMinutes={max} />
        <button type="button" className="btn" disabled={!text.trim() || !retention || busy} onClick={save}>{busy ? 'Đang lưu…' : 'Lưu text'}</button>
      </div>
      {error && <p className="err">{error}</p>}
      {list && list.length === 0 && <p className="empty">Chưa có text nào.</p>}
      {list?.map((n) => (
        <article key={n.id} className="note">
          <pre className="text-body">{n.text}</pre>
          <div className="note-foot">
            <span className="fmeta" title={'Hết hạn lúc ' + fmtDateTime(n.expiresAt)}>
              Lưu lúc {fmtDateTime(n.createdAt)} · hết hạn: {fmtRemaining(n.expiresAt)}
            </span>
            <span className="actions">
              <CopyButton text={n.text} label="Chép" />
              <button type="button" className="btn small ghost"
                onClick={() => setExtending(extending?.id === n.id ? null : { id: n.id, minutes: n.retentionMinutes || 1440 })}>Gia hạn</button>
              <button type="button" className="btn small ghost danger" onClick={() => act(() => api.remove(n.id))}>Xoá</button>
            </span>
          </div>
          {extending?.id === n.id && (
            <div className="extend">
              <span className="muted">Lưu thêm kể từ bây giờ:</span>
              <RetentionPicker value={extending.minutes} onChange={(m) => setExtending({ id: n.id, minutes: m })} maxMinutes={max} />
              <button type="button" className="btn small" disabled={!extending.minutes}
                onClick={() => act(async () => { await api.extend(n.id, extending.minutes); setExtending(null); })}>Lưu</button>
            </div>
          )}
        </article>
      ))}
    </section>
  );
}
