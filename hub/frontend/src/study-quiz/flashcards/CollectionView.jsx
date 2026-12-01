import { useState } from 'react';
import SharePanel from './SharePanel.jsx';
import { groupStats, setStats } from './LibraryView.jsx';

const pct = (known, total) => (total ? Math.round((known / total) * 100) : 0);
const kindOf = (s) => (s?.kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD');

/**
 * One group: its sets (open one, or study them all together), and for the owner: rename, choose / order sets,
 * share, delete. Sets the user cannot open (someone else's set in a group shared with them) are shown locked.
 */
export default function CollectionView({ ctrl, group: g, K, onOpenSet, onBack, onStudy, toast, confirm }) {
  const owner = g.role === 'OWNER';
  const [name, setName] = useState(null);       // null = not renaming
  const [editing, setEditing] = useState(null); // null | ordered set ids being edited
  const [busy, setBusy] = useState(false);
  const byId = new Map(ctrl.store.sets.map((s) => [s.id, s]));
  const st = groupStats(g, ctrl.store.sets);

  const run = async (fn, done) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast(done);
      return true;
    } catch (e) {
      toast(e.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const rename = async (e) => {
    e.preventDefault();
    if (await run(() => ctrl.renameCollection(g, name.trim()), 'Đã đổi tên nhóm')) setName(null);
  };

  const saveSets = async () => {
    if (await run(() => ctrl.setCollectionSets(g, editing), 'Đã lưu danh sách bộ của nhóm')) setEditing(null);
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Xoá nhóm “' + g.name + '”?',
      message: 'Chỉ xoá nhóm (và các lượt chia sẻ nhóm). Các bộ trong nhóm vẫn giữ nguyên.',
      confirmLabel: 'Xoá nhóm',
      danger: true,
    });
    if (ok && await run(() => ctrl.deleteCollection(g), 'Đã xoá nhóm “' + g.name + '”')) onBack();
  };

  const leave = async () => {
    const ok = await confirm({
      title: 'Rời nhóm “' + g.name + '”?',
      message: 'Bạn sẽ không xem được các bộ của nhóm này nữa (trừ bộ được chia sẻ riêng cho bạn). Tiến độ học được giữ lại.',
      confirmLabel: 'Rời nhóm',
      danger: true,
    });
    if (ok && await run(() => ctrl.leaveCollection(g), 'Đã rời nhóm “' + g.name + '”')) onBack();
  };

  // ---------- choose / order sets (owner) ----------
  const candidates = ctrl.store.sets.filter((s) => kindOf(s) === g.kind);
  const move = (i, d) => {
    const next = [...editing];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setEditing(next);
  };
  const toggle = (id) => setEditing(editing.includes(id) ? editing.filter((x) => x !== id) : [...editing, id]);

  return (
    <div className="group-view">
      <div className="group-head panel">
        <div className="group-title">
          <button type="button" className="linkish" onClick={onBack}>← Thư viện</button>
          {name === null ? (
            <h2>{g.name}{owner && <button type="button" className="btn sm ghost-edit" onClick={() => setName(g.name)}>Đổi tên</button>}</h2>
          ) : (
            <form className="lib-newgroup-row" onSubmit={rename}>
              <label className="sr" htmlFor="groupName">Tên nhóm</label>
              <input id="groupName" autoFocus maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn primary sm" type="submit" disabled={busy || !name.trim()}>Lưu</button>
              <button className="btn sm" type="button" onClick={() => setName(null)}>Huỷ</button>
            </form>
          )}
          <p className="eyebrow">
            {owner ? 'Nhóm của bạn' : 'Được chia sẻ' + (g.ownerEmail ? ' bởi ' + g.ownerEmail : '') + (g.role === 'EDITOR' ? ' · được sửa' : ' · chỉ xem')}
            {' · '}{g.setIds.length} bộ · {st.total} {K.unit}
          </p>
        </div>
        <div className="mastery">
          <div className="row"><span>Đã thuộc</span><span className="mono">{st.known} / {st.total}</span></div>
          <div className="bar"><i style={{ width: pct(st.known, st.total) + '%' }} /></div>
        </div>
        <div className="actions">
          <button className="btn primary" type="button" disabled={!st.open} onClick={onStudy}>Học cả nhóm</button>
          {owner && editing === null && <button className="btn" type="button" onClick={() => setEditing([...g.setIds])}>Chọn bộ</button>}
          {owner ? <button className="btn danger" type="button" onClick={remove}>Xoá nhóm</button>
            : <button className="btn danger" type="button" onClick={leave}>Rời nhóm</button>}
        </div>
      </div>

      {editing !== null ? (
        <section className="panel">
          <h3 style={{ fontSize: 16 }}>Chọn bộ cho nhóm</h3>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>Tick để thêm hoặc bỏ. Một bộ có thể nằm trong nhiều nhóm.</p>
          {editing.length > 0 && (
            <ol className="group-order">
              {editing.map((id, i) => (
                <li key={id}>
                  <span>{byId.get(id)?.name || 'Bộ không mở được'}</span>
                  <span className="actions">
                    <button className="btn sm" type="button" disabled={i === 0} aria-label="Lên" onClick={() => move(i, -1)}>↑</button>
                    <button className="btn sm" type="button" disabled={i === editing.length - 1} aria-label="Xuống" onClick={() => move(i, 1)}>↓</button>
                    <button className="btn sm danger" type="button" aria-label="Bỏ khỏi nhóm" onClick={() => toggle(id)}>×</button>
                  </span>
                </li>
              ))}
            </ol>
          )}
          <div className="group-pick">
            {candidates.map((s) => (
              <label key={s.id} className="check">
                <input type="checkbox" checked={editing.includes(s.id)} onChange={() => toggle(s.id)} />
                {' '}{s.name}{s.role !== 'OWNER' ? ' · được chia sẻ' : ''}
              </label>
            ))}
            {!candidates.length && <p className="muted">Chưa có bộ nào để thêm.</p>}
          </div>
          <div className="actions">
            <button className="btn primary" type="button" disabled={busy} onClick={saveSets}>{busy ? 'Đang lưu…' : 'Lưu danh sách'}</button>
            <button className="btn" type="button" onClick={() => setEditing(null)}>Huỷ</button>
          </div>
        </section>
      ) : (
        <section>
          {g.setIds.length ? (
            <ul className="lib-list">
              {g.setIds.map((id) => {
                const s = byId.get(id);
                if (!s) {
                  return (
                    <li key={id} className="lib-row locked">
                      <span className="lib-open">
                        <span className="lib-name">Bộ không mở được</span>
                        <span className="lib-sub">Bộ của người khác: cần chủ bộ chia sẻ trực tiếp cho bạn.</span>
                      </span>
                    </li>
                  );
                }
                const ss = setStats(s);
                return (
                  <li key={id} className="lib-row">
                    <button type="button" className="lib-open" onClick={() => onOpenSet(id)}>
                      <span className="lib-name">{s.name}</span>
                      <span className="lib-sub">{ss.total} {K.unit}{s.role !== 'OWNER' ? ' · được chia sẻ' : ''}</span>
                      <span className="lib-mastery"><span className="mono">{pct(ss.known, ss.total)}%</span>
                        <div className="bar"><i style={{ width: pct(ss.known, ss.total) + '%' }} /></div></span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <section className="panel empty">
              <h2 style={{ fontSize: 18 }}>Nhóm chưa có bộ nào</h2>
              {owner && <button className="btn primary" type="button" onClick={() => setEditing([])}>Chọn bộ</button>}
            </section>
          )}
        </section>
      )}

      {owner && (
        <SharePanel group set={{ id: g.id, name: g.name }} api={ctrl.groupApi} toast={toast} confirm={confirm} />
      )}
    </div>
  );
}
