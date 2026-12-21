import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { MAX_NOTE_TITLE, MAX_NOTE_CONTENT, MyNotesApi, NoteDraft } from '../myNotes.js';

const stamp = (iso) => iso ? new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const summarize = (n) => ({ id: n.id, title: n.title, preview: n.content.slice(0, 160), updatedAt: n.updatedAt, version: n.version });
const sorted = (list) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

export default function MyNotes({ session, active }) {
  const auth = session.auth;
  const [, redraw] = useState(0);
  const [visited, setVisited] = useState(active);
  useEffect(() => auth?.subscribe(() => redraw((n) => n + 1)), [auth]);
  useEffect(() => { if (active) setVisited(true); }, [active]);
  if (!active && !visited) return null;
  if (!auth?.user || !auth.verified) return (
    <section className="myfiles-msg">
      <h2>My Note</h2>
      <p className="muted">Ghi chú có tên, lưu không thời hạn và mở lại trên các máy cùng tài khoản.</p>
      <p className="muted">{!auth?.user ? 'Đăng nhập bằng tài khoản đã xác minh để bắt đầu.' : 'Tài khoản của bạn cần được quản trị viên xác minh để dùng My Note.'}</p>
      {!auth?.user && <button className="btn" onClick={() => document.querySelector('tb-topbar .tb-signin')?.click()}>Đăng nhập</button>}
    </section>
  );
  return <Notebook key={auth.user.id} auth={auth} active={active} />;
}

function Notebook({ auth, active }) {
  const api = useMemo(() => new MyNotesApi(auth), [auth]);
  const cacheKey = `ft-my-note-draft:${auth.user.id}`;
  const [notes, setNotes] = useState([]);
  const [initializing, setInitializing] = useState(true);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [query, setQuery] = useState('');
  const [wrap, setWrap] = useState(true);
  const [cursor, setCursor] = useState({ line: 1, column: 1 });
  const titleRef = useRef(null);
  const engine = useMemo(() => {
    const draft = new NoteDraft({ write: (note) => api.save(note), onSaved: (saved) => {
      setNotes((old) => sorted([summarize(saved), ...old.filter((n) => n.id !== saved.id)]));
      setActionError('');
    } });
    try { draft.recovered = draft.restore(JSON.parse(sessionStorage.getItem(cacheKey))); } catch { /* Storage unavailable. */ }
    return draft;
  }, [api, cacheKey]);
  const view = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [recovered, setRecovered] = useState(engine.recovered);

  useEffect(() => {
    let alive = true;
    engine.resume();
    (async () => {
      try {
        const list = await api.list();
        if (!alive) return;
        setNotes(sorted(list));
        if (!engine.state.dirty && list.length) {
          const first = await api.get(list[0].id);
          if (alive) engine.load(first);
        }
      } catch (e) { if (alive) setActionError(e.message); }
      finally { if (alive) setInitializing(false); }
    })();
    return () => { alive = false; engine.dispose(); };
  }, [api, engine]);

  useEffect(() => {
    try {
      if (view.dirty) sessionStorage.setItem(cacheKey, JSON.stringify(view));
      else sessionStorage.removeItem(cacheKey);
    } catch { /* beforeunload still protects an unsaved draft if browser storage is full. */ }
    if (!view.dirty) setRecovered(false);
  }, [view, cacheKey]);

  useEffect(() => {
    const unload = (e) => { if (engine.state.dirty) { e.preventDefault(); e.returnValue = ''; } };
    const key = (e) => {
      if (active && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (!e.isComposing && !initializing && !busy) void engine.save();
      }
    };
    window.addEventListener('keydown', key);
    window.addEventListener('beforeunload', unload);
    return () => { window.removeEventListener('keydown', key); window.removeEventListener('beforeunload', unload); };
  }, [active, engine, initializing, busy]);

  async function open(note) {
    if (busy || note?.id === engine.state.id) return;
    setBusy(true); setActionError('');
    try {
      if (!await engine.save()) return;
      engine.load(note ? await api.get(note.id) : null);
      setCursor({ line: 1, column: 1 });
      if (!note) { setQuery(''); requestAnimationFrame(() => titleRef.current?.focus()); }
    } catch (e) { setActionError(e.message); }
    finally { setBusy(false); }
  }

  async function refresh() {
    if (busy) return;
    setBusy(true); setActionError('');
    try {
      setNotes(sorted(await api.list()));
      if (!engine.state.dirty && engine.state.version !== null) engine.load(await api.get(engine.state.id));
    } catch (e) { setActionError(e.message); }
    finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm(`Xoá “${view.title || 'Ghi chú chưa đặt tên'}”? Không thể khôi phục.`)) return;
    setBusy(true); setActionError('');
    engine.cancelTimer();
    try {
      // Finish a write already in progress, then delete precisely that version.
      if (engine.inFlight && !await engine.inFlight) return;
      engine.cancelTimer();
      const current = engine.state;
      if (current.version !== null) await api.remove(current.id, current.version);
      const remaining = notes.filter((n) => n.id !== current.id);
      engine.load();
      setNotes(remaining);
      if (remaining.length) engine.load(await api.get(remaining[0].id));
    } catch (e) { setActionError(e.message); }
    finally { engine.schedule(); setBusy(false); }
  }

  async function reloadConflicted() {
    if (!window.confirm('Thay bản đang soạn bằng bản trên tài khoản? Các thay đổi chưa lưu ở đây sẽ bị bỏ.')) return;
    setBusy(true);
    try { engine.load(await api.get(view.id)); setActionError(''); }
    catch (e) { setActionError(e.message); }
    finally { setBusy(false); }
  }

  const filtered = notes.filter((n) => `${n.title} ${n.preview}`.toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi')));
  const currentIsNew = view.version === null;
  const status = view.error ? 'Chưa lưu được' : view.status === 'saving' ? 'Đang lưu…'
    : view.dirty ? 'Chưa lưu · tự lưu sau 5 giây' : view.updatedAt ? `Đã lưu lúc ${new Date(view.updatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}` : 'Sẵn sàng để viết';
  const updateCursor = (e) => {
    const before = e.currentTarget.value.slice(0, e.currentTarget.selectionStart);
    const lines = before.split('\n');
    setCursor({ line: lines.length, column: lines.at(-1).length + 1 });
  };

  return (
    <section className="notebook" aria-label="My Note" aria-busy={initializing}>
      <aside className="notebook-sidebar">
        <div className="notebook-sidebar-head"><h2>My Note <span className="notebook-count">{notes.length}</span></h2>
          <button type="button" className="btn small" disabled={busy || initializing || notes.length >= 200}
            title={notes.length >= 200 ? 'Đã đủ 200 ghi chú. Xoá bớt để tạo mới.' : 'Tạo ghi chú mới'} onClick={() => open(null)}>+ Ghi chú</button>
        </div>
        <label className="notebook-search"><span className="sr-only">Tìm tên hoặc phần đầu ghi chú</span>
          <input type="search" placeholder="Tìm ghi chú…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <div className="notebook-note-list" aria-label="Danh sách ghi chú">
          {currentIsNew && view.dirty && <button type="button" className="notebook-note selected" aria-current="true">
            <strong>{view.title || 'Ghi chú chưa đặt tên'}</strong><span>{view.content.slice(0, 100) || 'Chưa có nội dung'}</span><small>Bản nháp đang soạn</small>
          </button>}
          {initializing ? <p className="notebook-empty" role="status">Đang tải ghi chú…</p> : filtered.map((n) => (
            <button type="button" key={n.id} className={'notebook-note' + (n.id === view.id ? ' selected' : '')}
              aria-current={n.id === view.id ? 'true' : undefined} disabled={busy} onClick={() => open(n)}>
              <strong>{n.id === view.id ? view.title || 'Ghi chú chưa đặt tên' : n.title}</strong>
              <span>{(n.id === view.id ? view.content : n.preview) || 'Chưa có nội dung'}</span>
              <small>{stamp(n.updatedAt)}{n.id === view.id && view.dirty ? ' · chưa lưu' : ''}</small>
            </button>
          ))}
          {!initializing && !filtered.length && <p className="notebook-empty">{query ? 'Không tìm thấy ghi chú phù hợp.' : 'Một chỗ cho những điều bạn muốn giữ lại. Viết ghi chú đầu tiên ở bên cạnh.'}</p>}
        </div>
        <div className="notebook-sidebar-foot"><span>Lưu không thời hạn · {notes.length}/200</span>
          <button type="button" className="link-btn" disabled={busy || initializing} onClick={refresh}>Làm mới</button>
        </div>
      </aside>

      <div className="notebook-editor">
        <div className="notebook-toolbar">
          <span className="notebook-document-label">{currentIsNew ? 'GHI CHÚ MỚI' : 'GHI CHÚ'}</span>
          <div className="notebook-actions">
            <button type="button" className="btn ghost small" disabled={busy || initializing || (!view.dirty && currentIsNew)} onClick={remove}>{currentIsNew ? 'Bỏ bản nháp' : 'Xoá'}</button>
            <button type="button" className="btn small" disabled={busy || initializing || !view.dirty || view.conflict}
              onClick={() => void engine.save()} title="Lưu ngay (Ctrl+S hoặc ⌘S)">{view.status === 'saving' ? 'Đang lưu…' : 'Save'} <kbd>Ctrl S</kbd></button>
          </div>
        </div>
        {actionError && <div className="notebook-alert" role="alert">{actionError}</div>}
        {recovered && <p className="notebook-recovered">Đã khôi phục bản nháp chưa lưu trên tab này.</p>}
        {view.error && <div className="notebook-alert" role="alert"><span>{view.error}</span>
          <div className="notebook-alert-actions">
            {view.conflict ? <>
              <button type="button" className="btn ghost small" disabled={busy} onClick={reloadConflicted}>Tải bản trên tài khoản</button>
              <button type="button" className="btn small" disabled={busy} onClick={() => { engine.copy(); void engine.save(); }}>Lưu thành bản mới</button>
            </> : <button type="button" className="btn small" disabled={busy} onClick={() => void engine.save()}>Thử lưu lại</button>}
          </div>
        </div>}
        <label className="notebook-title"><span className="sr-only">Tên ghi chú</span>
          <input ref={titleRef} value={view.title} maxLength={MAX_NOTE_TITLE} disabled={busy || initializing}
            onChange={(e) => engine.edit('title', e.target.value)} placeholder="Ghi chú chưa đặt tên"
            onCompositionStart={() => engine.setComposing(true)} onCompositionEnd={() => engine.setComposing(false)} />
        </label>
        <label className="notebook-content"><span className="sr-only">Nội dung ghi chú</span>
          <textarea value={view.content} maxLength={MAX_NOTE_CONTENT} disabled={busy || initializing} wrap={wrap ? 'soft' : 'off'} spellCheck={false}
            placeholder="Bắt đầu viết ở đây…" onChange={(e) => { engine.edit('content', e.target.value); updateCursor(e); }} onSelect={updateCursor}
            onCompositionStart={() => engine.setComposing(true)} onCompositionEnd={() => engine.setComposing(false)} />
        </label>
        <div className="notebook-statusbar">
          <span className={'notebook-save-status' + (view.error ? ' failed' : view.dirty ? ' pending' : '')} role="status" aria-live="polite">{status}</span>
          <span className="notebook-position">Dòng {cursor.line}, cột {cursor.column} · {view.content.length.toLocaleString('vi-VN')}/{MAX_NOTE_CONTENT.toLocaleString('vi-VN')} ký tự</span>
          <label className="notebook-wrap"><input type="checkbox" checked={wrap} onChange={(e) => setWrap(e.target.checked)} /> Ngắt dòng</label>
        </div>
      </div>
    </section>
  );
}
