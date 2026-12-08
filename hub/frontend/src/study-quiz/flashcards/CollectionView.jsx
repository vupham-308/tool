import { useState } from 'react';
import { setToJson } from './jsonImport.js';
import { ShareButton } from './SharePanel.jsx';
import { groupStats, pctText, setStats } from './LibraryView.jsx';
import { fmtAgo, fmtDateTime } from './utils.js';

// Bar width, not rounded (3 of 656 still shows a sliver)
const width = (n, total) => (total ? Math.min(100, (n / total) * 100) : 0) + '%';
const kindOf = (s) => (s?.kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD');

/**
 * One group: its sets (open one, or study them all together), and for the owner: rename, choose / order sets,
 * share, delete. Sets the user cannot open (someone else's set in a group shared with them) are shown locked.
 */
export default function CollectionView({ ctrl, group: g, K, onOpenSet, onBack, onStudy, onNewSet, toast, confirm }) {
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
    if (await run(() => ctrl.renameCollection(g, name.trim()), 'Đã đổi tên folder')) setName(null);
  };

  // ---------- order of the sets (owner): drag a row, or the ↑ ↓ buttons; saved at once ----------
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const reorder = async (ids) => {
    const before = g.setIds;
    g.setIds = ids;   // show the new order right away
    rerender((n) => n + 1);
    try {
      await ctrl.setCollectionSets(g, ids);
    } catch (e) {
      g.setIds = before;
      rerender((n) => n + 1);
      toast(e.message);
    }
  };
  const moveTo = (id, to) => {
    const ids = g.setIds.filter((x) => x !== id);
    ids.splice(Math.max(0, Math.min(ids.length, to)), 0, id);
    if (ids.join() !== g.setIds.join()) reorder(ids);
  };
  const [, rerender] = useState(0);

  const saveSets = async () => {
    if (await run(() => ctrl.setCollectionSets(g, editing), 'Đã lưu danh sách bộ của folder')) setEditing(null);
  };

  const remove = async () => {
    const ok = await confirm({
      title: 'Xoá folder “' + g.name + '”?',
      message: 'Chỉ xoá folder (và các lượt chia sẻ folder). Các bộ trong folder vẫn giữ nguyên.',
      confirmLabel: 'Xoá folder',
      danger: true,
    });
    if (ok && await run(() => ctrl.deleteCollection(g), 'Đã xoá folder “' + g.name + '”')) onBack();
  };

  const leave = async () => {
    const ok = await confirm({
      title: 'Rời folder “' + g.name + '”?',
      message: 'Bạn sẽ không xem được các bộ của folder này nữa (trừ bộ được chia sẻ riêng cho bạn). Tiến độ học được giữ lại.',
      confirmLabel: 'Rời folder',
      danger: true,
    });
    if (ok && await run(() => ctrl.leaveCollection(g), 'Đã rời folder “' + g.name + '”')) onBack();
  };

  // ---------- choose / order sets (owner) ----------
  const candidates = ctrl.store.sets.filter((s) => kindOf(s) === g.kind);
  const move = (i, d) => {
    const next = [...editing];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    setEditing(next);
  };
  const toggle = (id) => setEditing(editing.includes(id) ? editing.filter((x) => x !== id) : [...editing, id]);
  const [q, setQ] = useState('');
  const shownCands = q.trim() ? candidates.filter((s) => s.name.toLowerCase().includes(q.trim().toLowerCase())) : candidates;

  // ---------- the ticked sets: copy their JSON, or delete them for good ----------
  const [copyText, setCopyText] = useState('');   // shown to copy by hand when the clipboard is blocked
  const ticked = (editing || []).map((id) => byId.get(id)).filter(Boolean);
  const mineTicked = ticked.filter((s) => s.role === 'OWNER');

  const copyJson = async () => {
    setCopyText('');
    await run(async () => {
      await ctrl.loadMany(ticked.map((s) => s.id));
      const ok = ticked.filter((s) => s.loaded);
      if (!ok.length) throw new Error('Không tải được nội dung các bộ đã chọn.');
      // One set: the same JSON as "Sao chép" of the set; several: a list of them
      const txt = ok.length === 1 ? setToJson(ok[0]) : JSON.stringify(ok.map((s) => JSON.parse(setToJson(s))), null, 2);
      const n = ok.reduce((a, s) => a + s.cards.filter((c) => c.k).length, 0);
      const missed = ticked.length - ok.length;
      try {
        await navigator.clipboard.writeText(txt);
        toast(`Đã sao chép JSON ${ok.length} bộ · ${n} ${K.unit}` + (missed ? ` (${missed} bộ không tải được)` : ''));
      } catch {
        setCopyText(txt);
        toast('Đã chọn sẵn nội dung, nhấn Ctrl+C để sao chép');
      }
    });
  };

  const deleteTicked = async () => {
    const list = mineTicked;
    const others = ticked.length - list.length;
    const names = list.slice(0, 5).map((s) => '“' + s.name + '”').join(', ') + (list.length > 5 ? ` và ${list.length - 5} bộ khác` : '');
    const ok = await confirm({
      title: `Xoá vĩnh viễn ${list.length} ${K.setWord}?`,
      message: names + '. Xoá mọi ' + K.unit + ', tiến độ, lịch sử và bộ con của các bộ này, kể cả với những người được chia sẻ, '
        + 'và bỏ chúng khỏi mọi folder. Không khôi phục được.'
        + (others ? ` ${others} bộ được chia sẻ cho bạn không xoá được, giữ nguyên.` : ''),
      confirmLabel: `Xoá ${list.length} bộ`,
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    const gone = [];
    let err = null;
    for (const s of list) {
      try {
        await ctrl.deleteSet(s);
        gone.push(s.id);
      } catch (e) {
        err = e.message;
      }
    }
    setEditing((ed) => (ed || []).filter((id) => !gone.includes(id)));
    g.setIds = g.setIds.filter((id) => !gone.includes(id));
    ctrl.reloadList();   // folders drop the deleted sets too
    setBusy(false);
    toast(err ? `Đã xoá ${gone.length}/${list.length} bộ. Lỗi: ${err}` : `Đã xoá ${gone.length} bộ`);
  };

  return (
    <div className="group-view">
      <div className="group-head panel">
        <div className="group-title">
          <button type="button" className="linkish" onClick={onBack}>← Thư viện</button>
          {name === null ? (
            <h2>{g.name}{owner && <button type="button" className="btn sm ghost-edit" onClick={() => setName(g.name)}>Đổi tên</button>}</h2>
          ) : (
            <form className="lib-newgroup-row" onSubmit={rename}>
              <label className="sr" htmlFor="groupName">Tên folder</label>
              <input id="groupName" autoFocus maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
              <button className="btn primary sm" type="submit" disabled={busy || !name.trim()}>Lưu</button>
              <button className="btn sm" type="button" onClick={() => setName(null)}>Huỷ</button>
            </form>
          )}
          <p className="eyebrow">
            {owner ? 'Folder của bạn' : 'Được chia sẻ' + (g.ownerEmail ? ' bởi ' + g.ownerEmail : '') + (g.role === 'EDITOR' ? ' · được sửa' : ' · chỉ xem')}
            {' · '}{g.setIds.length} bộ · {st.total} {K.unit}
          </p>
        </div>
        <div className="mastery">
          <div className="row">
            <span>Đã làm</span>
            <span className="mono">{st.answered} / {st.total} · {pctText(st.answered, st.total)}</span>
          </div>
          <div className="bar"><i style={{ width: width(st.answered, st.total) }} /></div>
          <div className="row muted" style={{ fontSize: 13 }}>
            <span>Đã thuộc</span><span className="mono">{st.known} / {st.total} · {pctText(st.known, st.total)}</span>
          </div>
        </div>
        <div className="actions">
          <button className="btn primary" type="button" disabled={!st.open} onClick={onStudy}>Học cả folder</button>
          {owner && editing === null && <button className="btn" type="button" onClick={() => setEditing([...g.setIds])}>Chọn bộ</button>}
          {owner && editing === null && <button className="btn" type="button" onClick={onNewSet}>+ Thêm bộ mới</button>}
          {owner && <ShareButton group set={{ id: g.id, name: g.name }} api={ctrl.groupApi} toast={toast} confirm={confirm} />}
          {owner ? <button className="btn danger" type="button" onClick={remove}>Xoá folder</button>
            : <button className="btn danger" type="button" onClick={leave}>Rời folder</button>}
        </div>
      </div>

      {editing !== null ? (
        <section className="panel group-edit">
          <div className="ge-head">
            <h3>Chọn bộ cho folder</h3>
            <p className="muted">Tick để thêm hoặc bỏ; một bộ có thể nằm trong nhiều folder. Các bộ đang tick cũng sao chép JSON hoặc xoá được cùng lúc.</p>
          </div>
          <div className="ge-cols">
            <div className="ge-col">
              <div className="ge-col-head">
                <span className="ge-title">Bộ của bạn <span className="ge-count">{editing.length}/{candidates.length}</span></span>
                <span className="ge-tools">
                  <button type="button" className="linkish" disabled={!shownCands.length}
                    onClick={() => setEditing([...editing, ...shownCands.map((x) => x.id).filter((id) => !editing.includes(id))])}>Chọn hết</button>
                  <button type="button" className="linkish" disabled={!editing.length}
                    onClick={() => setEditing(editing.filter((id) => !shownCands.some((x) => x.id === id)))}>Bỏ hết</button>
                </span>
              </div>
              {candidates.length > 6 && (
                <input className="ge-search" type="search" placeholder="Lọc theo tên…" aria-label="Lọc bộ theo tên" value={q}
                  onChange={(e) => setQ(e.target.value)} />
              )}
              <ul className="ge-list">
                {shownCands.map((s) => {
                  const on = editing.includes(s.id);
                  return (
                    <li key={s.id}>
                      <label className={'ge-row' + (on ? ' on' : '')}>
                        <input type="checkbox" className="ge-box" checked={on} onChange={() => toggle(s.id)} />
                        <span className="ge-name">{s.name}</span>
                        <span className="ge-sub">{setStats(s).total} {K.unit}{s.role !== 'OWNER' ? ' · được chia sẻ' : ''}</span>
                      </label>
                    </li>
                  );
                })}
                {!candidates.length && <li className="ge-empty">Chưa có bộ nào để thêm.</li>}
                {candidates.length > 0 && !shownCands.length && <li className="ge-empty">Không có bộ nào khớp “{q}”.</li>}
              </ul>
            </div>
            <div className="ge-col">
              <div className="ge-col-head">
                <span className="ge-title">Thứ tự trong folder <span className="ge-count">{editing.length}</span></span>
              </div>
              {editing.length > 0 ? (
                <ol className="ge-list ge-order">
                  {editing.map((id, i) => (
                    <li key={id} className="ge-row">
                      <span className="ge-pos">{i + 1}</span>
                      <span className="ge-name">{byId.get(id)?.name || 'Bộ không mở được'}</span>
                      <span className="ge-ctl">
                        <button className="order-btn" type="button" disabled={i === 0} aria-label="Lên" title="Lên" onClick={() => move(i, -1)}>↑</button>
                        <button className="order-btn" type="button" disabled={i === editing.length - 1} aria-label="Xuống" title="Xuống" onClick={() => move(i, 1)}>↓</button>
                        <button className="order-btn del" type="button" aria-label="Bỏ khỏi folder" title="Bỏ khỏi folder" onClick={() => toggle(id)}>×</button>
                      </span>
                    </li>
                  ))}
                </ol>
              ) : <p className="ge-empty">Chưa chọn bộ nào.</p>}
            </div>
          </div>
          {ticked.length > 0 && (
            <div className="group-bulk">
              <span className="muted">Đang tick {ticked.length} bộ:</span>
              <button className="btn sm" type="button" disabled={busy} onClick={copyJson}>Sao chép JSON</button>
              {mineTicked.length > 0 && (
                <button className="btn sm danger" type="button" disabled={busy} onClick={deleteTicked}>Xoá vĩnh viễn {mineTicked.length} bộ</button>
              )}
            </div>
          )}
          {copyText && (
            <textarea className="group-copy" readOnly value={copyText} aria-label="JSON các bộ đã chọn"
              ref={(el) => { if (el && document.activeElement !== el) { el.focus(); el.select(); } }} />
          )}
          <div className="actions">
            <button className="btn primary" type="button" disabled={busy} onClick={saveSets}>{busy ? 'Đang lưu…' : 'Lưu danh sách'}</button>
            <button className="btn" type="button" onClick={() => { setEditing(null); setCopyText(''); }}>Huỷ</button>
          </div>
        </section>
      ) : (
        <section>
          {g.setIds.length ? (
            <ul className="lib-list">
              {g.setIds.map((id, idx) => {
                const s = byId.get(id);
                const n = g.setIds.length;
                const order = owner && n > 1 && (
                  <span className="order-ctl">
                    <button type="button" className="order-btn" disabled={idx === 0} aria-label="Lên trên" title="Lên trên"
                      onClick={() => moveTo(id, idx - 1)}>↑</button>
                    <button type="button" className="order-btn" disabled={idx === n - 1} aria-label="Xuống dưới" title="Xuống dưới"
                      onClick={() => moveTo(id, idx + 1)}>↓</button>
                  </span>
                );
                const dnd = owner && n > 1 ? {
                  draggable: true,
                  onDragStart: (e) => { setDragId(id); e.dataTransfer.effectAllowed = 'move'; },
                  onDragOver: (e) => { if (dragId && dragId !== id) { e.preventDefault(); setOverId(id); } },
                  onDragLeave: () => setOverId((o) => (o === id ? null : o)),
                  onDrop: (e) => { e.preventDefault(); if (dragId && dragId !== id) moveTo(dragId, idx); setDragId(null); setOverId(null); },
                  onDragEnd: () => { setDragId(null); setOverId(null); },
                } : {};
                const cls = (dragId === id ? ' dragging' : '') + (overId === id ? ' drop-here' : '');
                const pos = <span className="pos" title={owner && n > 1 ? 'Kéo để đổi vị trí' : undefined}>{idx + 1}</span>;
                if (!s) {
                  return (
                    <li key={id} className={'lib-row ordered locked' + cls} {...dnd}>
                      {pos}
                      <span className="lib-open">
                        <span className="lib-name">Bộ không mở được</span>
                        <span className="lib-sub">Bộ của người khác: cần chủ bộ chia sẻ trực tiếp cho bạn.</span>
                      </span>
                      {order}
                    </li>
                  );
                }
                const ss = setStats(s);
                return (
                  <li key={id} className={'lib-row ordered' + cls} {...dnd}>
                    {pos}
                    <button type="button" className="lib-open" onClick={() => onOpenSet(id)}>
                      <span className="lib-name">{s.name}</span>
                      <span className="lib-sub">
                        {ss.total} {K.unit}{s.role !== 'OWNER' ? ' · được chia sẻ' : ''}
                        {s.updatedAt && <span title={'Cập nhật lúc ' + fmtDateTime(s.updatedAt)}> · cập nhật {fmtAgo(s.updatedAt)}</span>}
                      </span>
                      <span className="lib-mastery" title={`Đã làm ${ss.answered}/${ss.total} · đã thuộc ${ss.known}/${ss.total}`}>
                        <span className="mono">{ss.answered}/{ss.total} · {pctText(ss.answered, ss.total)}</span>
                        <div className="bar"><i style={{ width: width(ss.answered, ss.total) }} /></div></span>
                    </button>
                    {order}
                  </li>
                );
              })}
            </ul>
          ) : (
            <section className="panel empty">
              <h2 style={{ fontSize: 18 }}>Folder chưa có bộ nào</h2>
              {owner && (
                <div className="actions" style={{ justifyContent: 'center' }}>
                  <button className="btn primary" type="button" onClick={() => setEditing([])}>Chọn bộ có sẵn</button>
                  <button className="btn" type="button" onClick={onNewSet}>+ Thêm bộ mới</button>
                </div>
              )}
            </section>
          )}
        </section>
      )}

    </div>
  );
}
