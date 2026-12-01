import { useEffect, useState } from 'react';
import SubsetPicker from './SubsetPicker.jsx';

/**
 * "Bộ con" tab of a set: the caller's subsets of it (personal) and creating a new one.
 * A subset only keeps a list of this set's questions; it has its own progress, flags and history.
 */
export default function SubsetsPanel({ ctrl, set, active, unit, onOpen, toast }) {
  const list = ctrl.subLists.get(set.id);
  const [err, setErr] = useState('');
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!active) return;
    ctrl.loadSubsets(set.id).then(() => setErr(''), (e) => setErr(e.message));
  }, [active, ctrl, set.id]);

  const create = async (name, ids) => {
    setBusy(true);
    try {
      const s = await ctrl.createSubset(set.id, name, ids);
      setCreating(false);
      toast('Đã tạo bộ con “' + s.name + '” (' + s.cards.length + ' ' + unit + ')');
      onOpen(s.id);
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  if (creating) {
    return (
      <SubsetPicker cards={set.cards} unit={unit} submitLabel="Tạo bộ con" busy={busy}
        onSubmit={create} onCancel={() => setCreating(false)} />
    );
  }

  return (
    <div className="subsets">
      <div className="panel subsets-head">
        <div>
          <h3 style={{ fontSize: 18 }}>Bộ con</h3>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>
            Lấy một phần {unit} của bộ này (câu sai, câu có cờ, hoặc tự chọn) để làm lại riêng. Nội dung luôn theo bộ này;
            tiến độ, cờ và lịch sử của bộ con là riêng. Bộ con chỉ của bạn.
          </p>
        </div>
        <button className="btn primary" type="button" disabled={!set.cards.length} onClick={() => setCreating(true)}>+ Tạo bộ con</button>
      </div>
      {err && <p className="status err" role="alert">{err}</p>}
      {!list && !err && <p className="muted">Đang tải…</p>}
      {list && !list.length && <p className="muted" style={{ margin: 0 }}>Chưa có bộ con nào.</p>}
      {list && list.length > 0 && (
        <ul className="subset-list">
          {list.map((s) => (
            <li key={s.id}>
              <button type="button" className="subset-row" onClick={() => onOpen(s.id)}>
                <span className="t">{s.name}</span>
                <span className="mono muted">{s.correct} / {s.size} {unit} đúng</span>
                <span className="bar"><i style={{ width: (s.size ? (s.correct / s.size) * 100 : 0) + '%' }} /></span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
