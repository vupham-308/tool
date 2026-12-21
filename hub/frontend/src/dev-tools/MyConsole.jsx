import { useCallback, useEffect, useMemo, useState } from 'react';
import Copy from './Copy.jsx';
import {
  access, fileName, upgradeLegacyItems, KINDS, listItems, openInPoll, readItem, removeItem, SAVED, saveItem, toText,
} from './consoleStore.js';

// "My console": console commands kept on the account (each one a .txt file in "File của tôi", R2 of file-transfer).
// Verified accounts only: the storage itself refuses other accounts.

const EMPTY = { name: '', kind: 'code', match: '', desc: '', code: '', poll: null };

const ago = (iso) => {
  const t = Date.parse(iso);
  if (!t) return '';
  return new Date(t).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const daysLeft = (iso) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000));

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function MyConsole() {
  const [who, setWho] = useState(() => access());
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);       // the saved item being edited (null = a new one)
  const [draft, setDraft] = useState(EMPTY);
  const [base, setBase] = useState(EMPTY);    // draft as loaded / saved, to tell unsaved changes

  useEffect(() => {
    const on = () => setWho(access());
    window.addEventListener('tb-auth', on);
    return () => window.removeEventListener('tb-auth', on);
  }, []);

  const load = useCallback(async () => {
    if (access() !== 'verified') return;
    setError('');
    try {
      const list = await listItems();
      setItems(list);
      try {
        if (await upgradeLegacyItems(list)) {
          const updated = await listItems();
          setItems(updated);
          return updated;
        }
      } catch (e) {
        setError('Chưa chuyển được lệnh cũ sang lưu không thời hạn: ' + e.message);
        // Keep showing the original files, which remain readable and can be retried on the next open.
        const updated = await listItems();
        setItems(updated);
        return updated;
      }
      return list;
    } catch (e) {
      setError(e.message);
      setItems([]);
      return [];
    }
  }, []);

  useEffect(() => { if (who === 'verified') load(); else setItems(null); }, [who, load]);
  // Saved from "Gọi API lặp": refresh the list
  useEffect(() => {
    const on = () => load();
    window.addEventListener(SAVED, on);
    return () => window.removeEventListener(SAVED, on);
  }, [load]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(base);
  const set = (k) => (e) => setDraft((d) => ({ ...d, [k]: e.target.value }));
  const leave = () => !dirty || window.confirm('Bỏ các thay đổi chưa lưu?');

  const fresh = () => {
    if (!leave()) return;
    setSel(null); setDraft(EMPTY); setBase(EMPTY); setNote('');
  };

  const open = async (item) => {
    if (item.id === sel?.id || !leave()) return;
    setBusy('open'); setError(''); setNote('');
    try {
      const t = await readItem(item);
      const d = { ...EMPTY, ...t, name: t.name || item.name, kind: item.kind };
      delete d.saved;
      setSel(item); setDraft(d); setBase(d);
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const save = async () => {
    if (!draft.name.trim()) { setError('Đặt tên cho lệnh trước khi lưu.'); return; }
    if (!draft.code.trim() && !draft.poll) { setError('Chưa có code để lưu.'); return; }
    setBusy('save'); setError(''); setNote('');
    try {
      const saved = await saveItem({ ...draft, name: draft.name.trim() }, sel?.id);
      const list = await load();
      setSel(list.find((i) => i.id === saved?.id) || null);
      setBase(draft);
      setNote('Đã lưu "' + draft.name.trim() + '".');
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const remove = async () => {
    if (!sel || !window.confirm(`Xoá "${sel.name}"? File bị xoá khỏi kho, không khôi phục được.`)) return;
    setBusy('remove'); setError('');
    try {
      await removeItem(sel.id);
      setSel(null); setDraft(EMPTY); setBase(EMPTY);
      setNote('Đã xoá.');
      await load();
    } catch (e) { setError(e.message); }
    setBusy('');
  };

  const shown = useMemo(() => {
    const n = q.trim().toLowerCase();
    return (items || []).filter((i) => !n || i.name.toLowerCase().includes(n) || KINDS[i.kind].toLowerCase().includes(n));
  }, [items, q]);

  if (who !== 'verified') {
    return (
      <div className="mycon-gate">
        <h2>My console</h2>
        <p className="muted">Lưu các lệnh console (và cấu hình "Gọi API lặp") vào tài khoản, mở lại trên mọi máy.</p>
        <p className="status warn">
          {who === 'out'
            ? 'Đăng nhập (nút trên thanh trên cùng) bằng tài khoản đã xác minh để dùng My console.'
            : 'Tài khoản của bạn chưa được xác minh: chỉ tài khoản đã xác minh mới lưu được lệnh. Nhờ quản trị viên xác minh tài khoản.'}
        </p>
      </div>
    );
  }

  const kind = draft.kind;
  return (
    <div className="mycon">
      <aside className="mycon-list">
        <div className="toolbar">
          <input type="text" className="wide" value={q} placeholder="Tìm lệnh…" aria-label="Tìm lệnh" onChange={(e) => setQ(e.target.value)} />
          <button type="button" className="btn small" onClick={fresh}>+ Lệnh mới</button>
        </div>
        {items === null ? <p className="muted small">Đang tải…</p> : !items.length ? (
          <p className="muted small">Chưa có lệnh nào. Viết một lệnh rồi bấm Lưu, hoặc bấm "Lưu vào My console" ở tab Gọi API lặp.</p>
        ) : (
          <ul className="mycon-items" aria-label="Lệnh đã lưu">
            {shown.map((i) => (
              <li key={i.id}>
                <button type="button" className={'mycon-item' + (i.id === sel?.id ? ' on' : '')} aria-current={i.id === sel?.id} onClick={() => open(i)}>
                  <b>{i.name}</b>
                  <span className="muted small">
                    <span className={'k-' + i.kind}>{KINDS[i.kind]}</span> · {ago(i.savedAt)}
                    {i.expiresAt && daysLeft(i.expiresAt) <= 30 ? ' · còn ' + daysLeft(i.expiresAt) + ' ngày' : ''}
                  </span>
                </button>
              </li>
            ))}
            {!shown.length && <li className="muted small">Không có lệnh khớp "{q}".</li>}
          </ul>
        )}
        <p className="muted small">Mỗi lệnh là một file <code>.txt</code> trong File của tôi (Chuyển file), lưu không thời hạn cho tài khoản đã xác minh.</p>
      </aside>

      <section className="mycon-edit" aria-label="Soạn lệnh">
        <div className="pane-head">
          <h2>{sel ? sel.name : 'Lệnh mới'}</h2>
          <span className={'mycon-kind k-' + kind}>{KINDS[kind]}</span>
          {dirty && <span className="muted small">· chưa lưu</span>}
          <span className="grow" />
          {kind === 'poll' && draft.poll && (
            <button type="button" className="btn ghost small" onClick={() => leave() && openInPoll(draft.poll)}>Mở trong Gọi API lặp</button>
          )}
          <Copy text={draft.code} label="Sao chép" className="btn ghost small" />
          <button type="button" className="btn ghost small" disabled={!draft.code.trim()} onClick={() => download(toText(draft), fileName(draft))}>Tải .txt</button>
          {sel && <button type="button" className="btn ghost small danger" disabled={!!busy} onClick={remove}>Xoá</button>}
          <button type="button" className="btn small" disabled={!!busy || (!dirty && !!sel)} onClick={save}>{busy === 'save' ? 'Đang lưu…' : 'Lưu'}</button>
        </div>
        {error && <p className="status bad">{error}</p>}
        {note && !error && <p className="status ok">{note}</p>}
        <div className="mycon-fields">
          <label className="opt">Tên <input type="text" value={draft.name} maxLength={200} placeholder="vd. Bấm đặt hàng khi mở bán" onChange={set('name')} /></label>
          <label className="opt">Chạy ở trang <input type="text" className="wide" value={draft.match} placeholder="vd. https://hasaki.vn/* (để nhớ, không bắt buộc)" onChange={set('match')} /></label>
          <label className="opt mycon-desc">Ghi chú <input type="text" value={draft.desc} placeholder="lệnh này làm gì" onChange={set('desc')} /></label>
        </div>
        <textarea className="code mycon-code" spellCheck={false} value={draft.code} onChange={set('code')} aria-label="Code"
          placeholder={'// Dán hoặc viết lệnh console ở đây, vd.\ndocument.querySelectorAll(\'img\').forEach((i) => console.log(i.src));'} />
        {kind === 'poll' && !draft.code.trim() && (
          <p className="muted small">Mục này lưu cấu hình, không lưu script (script chứa request, có thể có token). Bấm "Mở trong Gọi API lặp", dán lại request để sinh code.</p>
        )}
        <p className="muted small">File trên kho được mã hoá khi truyền và khi lưu, nhưng ai có link chia sẻ của file đều đọc được: đừng lưu mật khẩu, token, cookie trong lệnh.</p>
        {busy === 'open' && <p className="muted small">Đang mở…</p>}
      </section>
    </div>
  );
}
