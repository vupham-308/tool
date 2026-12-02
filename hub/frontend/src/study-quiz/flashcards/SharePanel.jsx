import { useCallback, useEffect, useState } from 'react';

const PERM = { VIEW: 'Chỉ xem', EDIT: 'Được sửa' };

/**
 * Share a set (or a group, group = true) with other accounts by email (only the owner sees this panel).
 * api: the set API or the group API (same method names).
 */
export default function SharePanel({ set, api, toast, confirm, group = false }) {
  const [list, setList] = useState(null);
  const [email, setEmail] = useState('');
  const [perm, setPerm] = useState('VIEW');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      setList(await api.shares(set.id));
    } catch (e) {
      setErr(e.message);
    }
  }, [api, set.id]);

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
      <h3 style={{ fontSize: 16 }}>{group ? 'Chia sẻ folder' : 'Chia sẻ bộ thẻ'}</h3>
      <p className="muted" style={{ margin: 0, fontSize: 14 }}>
        {group
          ? 'Người nhận học được mọi bộ của bạn trong folder, kể cả bộ thêm vào sau. Bộ người khác chia sẻ cho bạn không được chuyển tiếp.'
          : 'Người được chia sẻ đăng nhập bằng tài khoản của họ và có tiến độ riêng; bạn không xem được tiến độ của họ.'}
      </p>
      <form className="share-form" onSubmit={add}>
        <label className="sr" htmlFor={idPrefix + 'Email'}>Email người nhận</label>
        <input id={idPrefix + 'Email'} type="email" required placeholder="email@vi-du.vn" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label className="sr" htmlFor={idPrefix + 'Perm'}>Quyền</label>
        <select id={idPrefix + 'Perm'} value={perm} onChange={(e) => setPerm(e.target.value)}>
          <option value="VIEW">{PERM.VIEW}</option>
          <option value="EDIT">{PERM.EDIT}</option>
        </select>
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Đang chia sẻ…' : 'Chia sẻ'}</button>
      </form>
      {err && <p className="status err" role="alert" style={{ margin: 0 }}>{err}</p>}
      {list && (list.length ? (
        <ul className="share-list">
          {list.map((s) => (
            <li key={s.id}>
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
