import { useMemo, useState } from 'react';
import { fmtAgo, noMarks } from './utils.js';

/** Counts of a set from the list (or from its cards once loaded). */
export function setStats(s) {
  if (s.loaded) {
    return { total: s.cards.length, known: s.cards.filter((c) => c.known).length, answered: s.cards.filter((c) => c.answered).length };
  }
  return { total: s.questionCount || 0, known: s.correctCount || 0, answered: s.answeredCount || 0 };
}

/** Counts of a group: sum over the member sets the user can open (others are locked). */
export function groupStats(g, sets) {
  const byId = new Map(sets.map((s) => [s.id, s]));
  let total = 0;
  let known = 0;
  let answered = 0;
  let open = 0;
  for (const id of g.setIds || []) {
    const s = byId.get(id);
    if (!s) continue;
    const st = setStats(s);
    total += st.total;
    known += st.known;
    answered += st.answered;
    open++;
  }
  return { total, known, answered, open, locked: (g.setIds || []).length - open };
}

/** "0%", "0,5%", "12%": one decimal under 10% so a few questions out of hundreds still show. */
export function pctText(n, total) {
  const v = total ? (n / total) * 100 : 0;
  if (!v) return '0%';
  return (v < 10 ? (Math.floor(v * 10) / 10).toString().replace('.', ',') : Math.round(v)) + '%';
}

/**
 * Right / wrong of a set or group: "✓ right · ✗ wrong · not done", with a bar split in green (right) and red (wrong).
 * right = questions whose last answer was correct ("đã thuộc"), wrong = answered with the last answer wrong.
 */
export function Progress({ st }) {
  const { total, known: right, answered } = st;
  const wrong = Math.max(0, answered - right);
  const left = Math.max(0, total - answered);
  const pc = (n) => (total ? Math.min(100, (n / total) * 100) : 0) + '%';
  return (
    <span className="lib-mastery" title={`Đúng ${right} · sai ${wrong} · chưa làm ${left} / ${total} câu`}>
      <span className="lib-pct">
        <span className="mono">
          <b className="score-right">✓ {right}</b>{' · '}<b className="score-wrong">✗ {wrong}</b>
          <span className="score-total"> / {total}</span>
        </span>
        <span className="mono">{pctText(right, total)}</span>
      </span>
      <div className="bar score-bar"><i style={{ width: pc(right) }} /><i className="wrong" style={{ width: pc(wrong) }} /></div>
    </span>
  );
}

const FolderIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
    <path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.4l2 2h8.6A1.5 1.5 0 0 1 21 9.5v8A1.5 1.5 0 0 1 19.5 19h-15A1.5 1.5 0 0 1 3 17.5z" />
  </svg>
);

/**
 * Library of one kind (Flashcard / Quiz): groups, my sets, sets shared with me. Opening a set goes to the study tabs,
 * opening a group goes to the group page.
 */
export default function LibraryView({ ctrl, kind, K, onOpenSet, onOpenGroup, onNew, toast, confirm }) {
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('recent');
  const [newGroup, setNewGroup] = useState(null);   // null | name being typed
  const [busy, setBusy] = useState(false);
  const [addFor, setAddFor] = useState(null);       // set id whose "add to group" menu is open

  const f = noMarks(q.trim());
  const match = (name) => !f || noMarks(name).includes(f);
  const order = (list) => (sort === 'name' ? [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi')) : list);

  const allSets = ctrl.store.sets.filter((s) => (s.kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD') === kind);
  const groups = order(ctrl.store.collections.filter((g) => g.kind === kind && match(g.name)));
  const mine = order(allSets.filter((s) => s.role === 'OWNER' && match(s.name)));
  const shared = order(allSets.filter((s) => s.role !== 'OWNER' && match(s.name)));
  const myGroups = useMemo(() => ctrl.store.collections.filter((g) => g.kind === kind && g.role === 'OWNER'),
    [ctrl.store.collections, kind]);

  const createGroup = async (e) => {
    e.preventDefault();
    if (!newGroup?.trim()) return;
    setBusy(true);
    try {
      const g = await ctrl.createCollection(newGroup.trim(), kind);
      setNewGroup(null);
      onOpenGroup(g.id, true);
    } catch (ex) {
      toast(ex.message);
    } finally {
      setBusy(false);
    }
  };

  const toggleIn = async (g, setId) => {
    const ids = g.setIds.includes(setId) ? g.setIds.filter((x) => x !== setId) : [...g.setIds, setId];
    try {
      await ctrl.setCollectionSets(g, ids);
      toast(g.setIds.includes(setId) ? 'Đã thêm vào folder “' + g.name + '”' : 'Đã bỏ khỏi folder “' + g.name + '”');
    } catch (ex) {
      toast(ex.message);
    }
  };

  const removeSet = async (s) => {
    setAddFor(null);
    const mine = s.role === 'OWNER';
    const ok = await confirm(mine ? {
      title: 'Xoá ' + K.setWord + ' “' + s.name + '”?',
      message: 'Xoá vĩnh viễn mọi ' + K.unit + ', tiến độ, lịch sử và bộ con, kể cả với những người được chia sẻ. Không khôi phục được.',
      confirmLabel: 'Xoá vĩnh viễn',
      danger: true,
    } : {
      title: 'Rời bộ “' + s.name + '”?',
      message: 'Bạn sẽ không xem được bộ này nữa. Tiến độ, lịch sử và bộ con của bạn với bộ này bị xoá vĩnh viễn.',
      confirmLabel: 'Rời bộ',
      danger: true,
    });
    if (!ok) return;
    try {
      await (mine ? ctrl.deleteSet(s) : ctrl.leaveSet(s));
      ctrl.reloadList();   // folders drop the set too
      toast(mine ? 'Đã xoá “' + s.name + '”' : 'Đã rời bộ “' + s.name + '”');
    } catch (ex) {
      toast(ex.message);
    }
  };

  const setRow = (s) => {
    const st = setStats(s);
    return (
      <li key={s.id} className="lib-row">
        <button type="button" className="lib-open" onClick={() => onOpenSet(s.id)}>
          <span className="lib-name">{s.name}</span>
          <span className="lib-sub">
            {st.total} {K.unit}{s.role !== 'OWNER' ? ' · ' + (s.ownerEmail ? 'của ' + s.ownerEmail : 'được chia sẻ') + (s.role === 'EDITOR' ? ' · được sửa' : ' · chỉ xem') : ''}
            {s.updatedAt ? ' · cập nhật ' + fmtAgo(s.updatedAt) : ''}
          </span>
          <Progress st={st} />
        </button>
        <div className="lib-more">
          <button type="button" className="icon-btn ghost" aria-expanded={addFor === s.id} aria-label={'Tuỳ chọn cho “' + s.name + '”'}
            title="Tuỳ chọn" onClick={() => setAddFor(addFor === s.id ? null : s.id)}>
            <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="currentColor"><circle cx="5" cy="12" r="1.9" /><circle cx="12" cy="12" r="1.9" /><circle cx="19" cy="12" r="1.9" /></svg>
          </button>
          {addFor === s.id && (
            <div className="lib-menu" role="menu">
              {myGroups.length > 0 && (
                <>
                  <p className="muted">Thêm vào folder</p>
                  {myGroups.map((g) => (
                    <label key={g.id} className="check">
                      <input type="checkbox" checked={g.setIds.includes(s.id)} onChange={() => toggleIn(g, s.id)} /> {g.name}
                    </label>
                  ))}
                  <hr />
                </>
              )}
              <button type="button" className="menu-item danger" role="menuitem" onClick={() => removeSet(s)}>
                {s.role === 'OWNER' ? 'Xoá ' + K.setWord : 'Rời bộ này'}
              </button>
            </div>
          )}
        </div>
      </li>
    );
  };

  const empty = !allSets.length && !groups.length && !f;

  return (
    <div className="library" onClick={(e) => { if (addFor && !e.target.closest('.lib-more')) setAddFor(null); }}>
      <div className="lib-tools">
        <label className="sr" htmlFor="libSearch">Tìm {K.setWord} hoặc folder</label>
        <input id="libSearch" type="search" placeholder={'Tìm ' + K.setWord + ' hoặc folder…'} value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="sr" htmlFor="libSort">Sắp xếp</label>
        <select id="libSort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="recent">Mới sửa gần đây</option>
          <option value="name">Tên A – Z</option>
        </select>
        <button className="btn" type="button" onClick={() => setNewGroup('')}>+ Folder mới</button>
        <button className="btn primary" type="button" onClick={onNew}>+ Thêm mới</button>
      </div>

      {newGroup !== null && (
        <form className="panel lib-newgroup" onSubmit={createGroup}>
          <label className="lbl" htmlFor="newGroupName">Tên folder</label>
          <div className="lib-newgroup-row">
            <input id="newGroupName" autoFocus maxLength={200} placeholder="vd: PRM393 – Tất cả đề" value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)} />
            <button className="btn primary" type="submit" disabled={busy || !newGroup.trim()}>Tạo folder</button>
            <button className="btn" type="button" onClick={() => setNewGroup(null)}>Huỷ</button>
          </div>
        </form>
      )}

      {empty ? (
        <section className="panel empty">
          <h2 style={{ fontSize: 20 }}>Chưa có {K.setWord} nào</h2>
          <div className="actions" style={{ justifyContent: 'center' }}>
            <button className="btn primary" type="button" onClick={onNew}>+ Thêm mới</button>
          </div>
        </section>
      ) : (
        <>
          {groups.length > 0 && (
            <section>
              <h3 className="lib-h">Folder <span className="lib-count">{groups.length}</span></h3>
              <div className="lib-groups">
                {groups.map((g) => {
                  const st = groupStats(g, ctrl.store.sets);
                  return (
                    <button key={g.id} type="button" className="lib-group" onClick={() => onOpenGroup(g.id)}>
                      <span className="lib-group-top">
                        <span className="lib-ico"><FolderIcon /></span>
                        <span className="lib-group-txt">
                          <span className="lib-name">{g.name}</span>
                          <span className="lib-sub">
                            {g.setIds.length} bộ · {st.total} {K.unit}{g.role !== 'OWNER' ? ' · được chia sẻ' : ''}
                          </span>
                        </span>
                      </span>
                      <Progress st={st} />
                    </button>
                  );
                })}
              </div>
            </section>
          )}
          <section>
            <h3 className="lib-h">{K.setWord[0].toUpperCase() + K.setWord.slice(1)} của tôi <span className="lib-count">{mine.length}</span></h3>
            {mine.length ? <ul className="lib-list">{mine.map(setRow)}</ul>
              : <p className="muted">{f ? 'Không có bộ nào khớp.' : 'Chưa có bộ nào.'}</p>}
          </section>
          {shared.length > 0 && (
            <section>
              <h3 className="lib-h">Được chia sẻ với tôi <span className="lib-count">{shared.length}</span></h3>
              <ul className="lib-list">{shared.map(setRow)}</ul>
            </section>
          )}
        </>
      )}
    </div>
  );
}
