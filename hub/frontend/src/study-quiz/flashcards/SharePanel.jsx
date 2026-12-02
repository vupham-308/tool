import { useCallback, useEffect, useRef, useState } from 'react';

const PERM = { VIEW: 'Chỉ xem', EDIT: 'Được sửa' };

/**
 * Share a set (or a group, group = true) with other accounts by email (only the owner sees this panel).
 * api: the set API or the group API (same method names).
 */
/**
 * "Chia sẻ" button: the share panel opens in a dialog (shows how many people it is shared with once known).
 */
export function ShareButton(props) {
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
  }, [open]);
  const close = () => { ref.current?.close(); setOpen(false); };
  return (
    <>
      <button className="btn share-btn" type="button" onClick={() => setOpen(true)}>
        <svg className="share-ico" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.2a6.5 6.5 0 0 1 3.5 5.8" />
        </svg>
        Chia sẻ{count ? <span className="n">{count}</span> : null}
      </button>
      {open && (
        <dialog ref={ref} className="share-dialog" aria-labelledby="shareTitle"
          onCancel={(e) => { e.preventDefault(); close(); }}
          onClick={(e) => { if (e.target === ref.current) close(); }}>
          <SharePanel {...props} onCount={setCount} onClose={close} />
        </dialog>
      )}
    </>
  );
}

export default function SharePanel({ set, api, toast, confirm, group = false, onCount, onClose }) {
  const [list, setList] = useState(null);
  const [email, setEmail] = useState('');
  const [perm, setPerm] = useState('VIEW');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      const l = await api.shares(set.id);
      setList(l);
      onCount?.(l.length);
    } catch (e) {
      setErr(e.message);
    }
  }, [api, set.id, onCount]);

  useEffect(() => { load(); }, [load]);

  const add = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErr('');
    try {
      const s = await api.share(set.id, email, perm);
      setEmail('');
      toast('Đã chia sẻ ' + (group ? 'folder ' : '') + '“' + set.name + '” cho ' + s.email + ' (' + PERM[s.permission].toLowerCase() + ')');
      await load();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const change = async (s, permission) => {
    try {
      await api.changeShare(set.id, s.id, permission);
      toast('Đã đổi quyền của ' + s.email + ' thành “' + PERM[permission].toLowerCase() + '”');
      await load();
    } catch (e) {
      toast(e.message);
    }
  };

  const revoke = async (s) => {
    const ok = await confirm(group ? {
      title: 'Thu hồi quyền của ' + s.email + '?',
      message: 'Người này sẽ không xem được folder “' + set.name + '” và các bộ của bạn trong folder nữa '
        + '(trừ bộ bạn chia sẻ riêng cho họ). Tiến độ học của họ được giữ lại.',
      confirmLabel: 'Thu hồi',
      danger: true,
    } : {
      title: 'Thu hồi quyền của ' + s.email + '?',
      message: 'Người này sẽ không xem được bộ “' + set.name + '” nữa. Toàn bộ tiến độ và lịch sử học của họ với bộ này '
        + 'sẽ bị xoá vĩnh viễn và không khôi phục được, kể cả khi bạn chia sẻ lại sau này.',
      confirmLabel: 'Thu hồi và xoá dữ liệu',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.revokeShare(set.id, s.id);
      toast('Đã thu hồi quyền của ' + s.email);
      await load();
    } catch (e) {
      toast(e.message);
    }
  };

  const idPrefix = group ? 'groupShare' : 'share';
  return (
    <div className="panel share">
      <div className="share-top">
        <div>
          <h3 id="shareTitle">{group ? 'Chia sẻ folder' : 'Chia sẻ bộ'}</h3>
          <p className="share-name">“{set.name}”</p>
        </div>
        {onClose && <button className="btn sm ghost share-x" type="button" aria-label="Đóng" onClick={onClose}>✕</button>}
      </div>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        {group
          ? 'Người nhận học được mọi bộ của bạn trong folder, kể cả bộ thêm vào sau. Bộ người khác chia sẻ cho bạn không được chuyển tiếp.'
          : 'Người được chia sẻ đăng nhập bằng tài khoản của họ và có tiến độ riêng; bạn không xem được tiến độ của họ.'}
      </p>
      <form className="share-form" onSubmit={add}>
        <label className="sr" htmlFor={idPrefix + 'Email'}>Email người nhận</label>
        <input id={idPrefix + 'Email'} type="email" required autoFocus placeholder="email@vi-du.vn" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="sr" htmlFor={idPrefix + 'Perm'}>Quyền</label>
        <select id={idPrefix + 'Perm'} value={perm} onChange={(e) => setPerm(e.target.value)}>
          <option value="VIEW">{PERM.VIEW}</option>
          <option value="EDIT">{PERM.EDIT}</option>
        </select>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Đang chia sẻ…' : 'Chia sẻ'}</button>
      </form>
      {err && <p className="status err" role="alert" style={{ margin: 0 }}>{err}</p>}
      {list && list.length > 0 && <p className="lbl" style={{ margin: '4px 0 0' }}>Đã chia sẻ cho {list.length} người</p>}
      {list && (list.length ? (
        <ul className="share-list">
          {list.map((s) => (
            <li key={s.id}>
              <span className="share-avatar" aria-hidden="true">{s.email.slice(0, 1).toUpperCase()}</span>
              <span className="share-email">{s.email}</span>
              <span className={'chip' + (s.opened ? ' good' : '')}>{s.opened ? 'Đã mở' : 'Chưa mở'}</span>
              <select value={s.permission} aria-label={'Quyền của ' + s.email} onChange={(e) => change(s, e.target.value)}>
                <option value="VIEW">{PERM.VIEW}</option>
                <option value="EDIT">{PERM.EDIT}</option>
              </select>
              <button className="btn danger sm" type="button" onClick={() => revoke(s)}>Thu hồi</button>
            </li>
          ))}
        </ul>
      ) : <p className="muted" style={{ margin: 0, fontSize: 14 }}>Chưa chia sẻ cho ai.</p>)}
    </div>
  );
}
