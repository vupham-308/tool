import { useMemo, useState } from 'react';
import { answerText, noMarks } from './utils.js';

/** Answered at least once in the current round and not right now. */
export const isWrong = (c) => !!c.answered && !c.known;

const PAGE = 200;

/**
 * Picks questions of the parent set for a subset: quick picks (wrong / flagged / both) or any list by hand.
 * cards: the parent's cards (their wrong / flag state is the parent's). initial: question ids already chosen.
 */
export default function SubsetPicker({ cards, initial, initialName, submitLabel, busy, onSubmit, onCancel, unit }) {
  const [picked, setPicked] = useState(() => new Set(initial || []));
  const [name, setName] = useState(initialName || '');
  const [show, setShow] = useState('all');   // all | picked | wrong | flagged
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [err, setErr] = useState('');

  const wrong = useMemo(() => cards.filter(isWrong), [cards]);
  const flagged = useMemo(() => cards.filter((c) => c.flagged), [cards]);
  const both = useMemo(() => cards.filter((c) => isWrong(c) || c.flagged), [cards]);

  const quick = (list, label) => {
    setPicked(new Set(list.map((c) => c.id)));
    if (!name.trim() || name === initialName || /^(Câu sai|Câu có cờ|Câu sai và có cờ)$/.test(name)) setName(label);
    setErr('');
  };
  const toggle = (id) => setPicked((p) => {
    const n = new Set(p);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  });

  const needle = noMarks(q.trim());
  const list = cards.filter((c) => {
    if (show === 'picked' && !picked.has(c.id)) return false;
    if (show === 'wrong' && !isWrong(c)) return false;
    if (show === 'flagged' && !c.flagged) return false;
    return !needle || noMarks(c.k + ' ' + answerText(c)).includes(needle);
  });

  const submit = (e) => {
    e.preventDefault();
    if (!name.trim()) { setErr('Đặt tên cho bộ con.'); return; }
    // Keep the parent's order
    const ids = cards.filter((c) => picked.has(c.id)).map((c) => c.id);
    if (!ids.length) { setErr('Chọn ít nhất một ' + unit + '.'); return; }
    onSubmit(name.trim(), ids);
  };

  return (
    <form className="panel subset-picker" onSubmit={submit}>
      <div className="field">
        <label className="lbl" htmlFor="subName">Tên bộ con</label>
        <input id="subName" value={name} maxLength={200} placeholder="Ví dụ: Câu sai tuần 1" onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="field">
        <span className="lbl">Chọn nhanh</span>
        <div className="actions">
          <button className="btn sm" type="button" disabled={!wrong.length} onClick={() => quick(wrong, 'Câu sai')}>Câu sai ({wrong.length})</button>
          <button className="btn sm" type="button" disabled={!flagged.length} onClick={() => quick(flagged, 'Câu có cờ')}>⚑ Câu có cờ ({flagged.length})</button>
          <button className="btn sm" type="button" disabled={!both.length} onClick={() => quick(both, 'Câu sai và có cờ')}>Cả hai ({both.length})</button>
          <button className="btn sm ghost" type="button" disabled={!picked.size} onClick={() => setPicked(new Set())}>Bỏ chọn hết</button>
        </div>
        <span className="muted" style={{ fontSize: 13 }}>
          “Câu sai”: đã trả lời trong lượt đang học của bộ này và chưa đúng. Có thể tick thêm / bỏ từng {unit} bên dưới.
        </span>
      </div>

      <div className="picker-bar">
        <input type="search" placeholder={'Tìm ' + unit} value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} />
        <select value={show} onChange={(e) => { setShow(e.target.value); setLimit(PAGE); }} aria-label="Hiện">
          <option value="all">Tất cả ({cards.length})</option>
          <option value="picked">Đã chọn ({picked.size})</option>
          <option value="wrong">Câu sai ({wrong.length})</option>
          <option value="flagged">Có cờ ({flagged.length})</option>
        </select>
        <span className="mono muted">Đã chọn {picked.size}</span>
      </div>
      <ul className="picker-list">
        {list.slice(0, limit).map((c) => {
          const n = cards.indexOf(c) + 1;
          return (
            <li key={c.id}>
              <label className={picked.has(c.id) ? 'on' : ''}>
                <input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} />
                <span className="mono muted n">{n}</span>
                <span className="t">{c.k}</span>
                {isWrong(c) && <span className="chip bad">sai</span>}
                {c.flagged && <span className="chip flag">⚑</span>}
              </label>
            </li>
          );
        })}
        {!list.length && <li className="muted" style={{ padding: 8 }}>Không có {unit} nào.</li>}
      </ul>
      {list.length > limit && (
        <button className="btn sm" type="button" onClick={() => setLimit(limit + PAGE)}>Hiện thêm ({list.length - limit})</button>
      )}

      <p className="status err" role="status">{err}</p>
      <div className="actions">
        <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Đang lưu…' : submitLabel}</button>
        <button className="btn" type="button" onClick={onCancel}>Huỷ</button>
      </div>
    </form>
  );
}
