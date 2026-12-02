import { useState } from 'react';
import FlashView from './FlashView.jsx';
import LearnView from './LearnView.jsx';
import TestView from './TestView.jsx';
import { setStats } from './LibraryView.jsx';
import { shuffle } from './utils.js';

const TABS = {
  FLASHCARD: [['flashcard', 'Thẻ ghi nhớ'], ['quiz', 'Trắc nghiệm'], ['test', 'Kiểm tra']],
  QUIZ: [['quiz', 'Làm bài'], ['test', 'Kiểm tra']],
};

/**
 * Study a whole group: pick the sets and the mode, then study the questions of all of them together.
 * The questions are the very card objects of their own sets (a read-only "virtual set"), so every answer is saved as
 * progress of the set the question belongs to.
 */
export default function GroupStudy({ ctrl, group: g, K, onBack, toast }) {
  const open = g.setIds.filter((id) => ctrl.store.sets.some((s) => s.id === id));
  const [chosen, setChosen] = useState(open);
  const [mode, setMode] = useState('all');   // all | unknown | flagged
  const [limit, setLimit] = useState('');
  const [session, setSession] = useState(null);   // { set, members }
  const [tab, setTab] = useState(TABS[g.kind][0][0]);
  const [loading, setLoading] = useState(false);
  const [preset, setPreset] = useState(null);
  const [round, setRound] = useState(0);

  const byId = new Map(ctrl.store.sets.map((s) => [s.id, s]));
  const total = chosen.reduce((n, id) => n + (byId.get(id) ? setStats(byId.get(id)).total : 0), 0);

  const start = async () => {
    setLoading(true);
    try {
      await ctrl.loadMany(chosen);
      const members = chosen.map((id) => byId.get(id)).filter((s) => s?.loaded);
      let cards = members.flatMap((s) => s.cards);
      if (mode === 'unknown') cards = cards.filter((c) => !c.known);
      if (mode === 'flagged') cards = cards.filter((c) => c.flagged);
      const n = parseInt(limit, 10);
      if (n > 0 && n < cards.length) cards = shuffle(cards).slice(0, n);
      if (!cards.length) {
        toast(mode === 'unknown' ? 'Không còn câu nào chưa thuộc trong các bộ đã chọn.'
          : mode === 'flagged' ? 'Các bộ đã chọn chưa có câu nào được gắn cờ.' : 'Các bộ đã chọn chưa có câu nào.');
        return;
      }
      setSession({
        members,
        set: { id: 'group:' + g.id + ':' + Date.now(), name: g.name, kind: g.kind, role: 'VIEWER', loaded: true, cards },
      });
      setTab(TABS[g.kind][0][0]);
      setPreset(null);
      setRound((r) => r + 1);
    } catch (e) {
      toast(e.message);
    } finally {
      setLoading(false);
    }
  };

  if (!session) {
    return (
      <div className="group-view">
        <div className="panel group-setup">
          <button type="button" className="linkish" onClick={onBack}>← Folder “{g.name}”</button>
          <h2>Học cả folder</h2>
          <fieldset>
            <legend className="lbl">Các bộ</legend>
            <div className="group-pick">
              {open.map((id) => {
                const s = byId.get(id);
                return (
                  <label key={id} className="check">
                    <input type="checkbox" checked={chosen.includes(id)}
                      onChange={() => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id])} />
                    {' '}{s.name} <span className="muted">· {setStats(s).total} {K.unit}</span>
                  </label>
                );
              })}
            </div>
            <div className="actions">
              <button className="btn sm" type="button" onClick={() => setChosen(open)}>Chọn tất cả</button>
              <button className="btn sm" type="button" onClick={() => setChosen([])}>Bỏ chọn</button>
            </div>
          </fieldset>
          <fieldset>
            <legend className="lbl">Câu hỏi</legend>
            <label className="check"><input type="radio" name="gmode" checked={mode === 'all'} onChange={() => setMode('all')} /> Tất cả</label>
            <label className="check"><input type="radio" name="gmode" checked={mode === 'unknown'} onChange={() => setMode('unknown')} /> Chỉ câu chưa thuộc</label>
            <label className="check"><input type="radio" name="gmode" checked={mode === 'flagged'} onChange={() => setMode('flagged')} /> Chỉ câu có cờ</label>
            <label className="group-limit">
              Giới hạn
              <input type="number" min="1" placeholder="tất cả" value={limit} onChange={(e) => setLimit(e.target.value)} />
              câu ngẫu nhiên
            </label>
          </fieldset>
          <div className="actions">
            <button className="btn primary" type="button" disabled={!chosen.length || loading} onClick={start}>
              {loading ? 'Đang tải câu hỏi…' : `Bắt đầu (${total} ${K.unit})`}
            </button>
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Câu được trộn từ các bộ đã chọn. Kết quả từng câu được lưu vào tiến độ của bộ chứa câu đó.
          </p>
        </div>
      </div>
    );
  }

  const set = session.set;
  const commit = () => ctrl.commitProgress(session.members);
  const onTab = (t) => { if (TABS[g.kind].some(([id]) => id === t)) setTab(t); };
  const common = { set, commit, onTab, toast, editable: false, kind: g.kind, onFlag: (c) => ctrl.toggleFlag(c) };
  const studyCards = (keys) => {
    if (g.kind !== 'FLASHCARD') return;
    setPreset(keys);
    setRound((r) => r + 1);
    setTab('flashcard');
  };

  return (
    <div className="group-view">
      <section className="sethead">
        <div>
          <p className="eyebrow">Học cả folder · {session.members.length} bộ · {set.cards.length} {K.unit}</p>
          <h2>{g.name}</h2>
        </div>
        <div className="top-actions">
          <button className="btn" type="button" onClick={() => setSession(null)}>Đổi lựa chọn</button>
          <button className="btn" type="button" onClick={onBack}>← Folder</button>
        </div>
      </section>
      <nav className="tabs" role="tablist" aria-label="Chế độ học">
        {TABS[g.kind].map(([id, label]) => (
          <button key={id} className="tab" role="tab" type="button" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
        ))}
      </nav>
      <main>
        {g.kind === 'FLASHCARD' && (
          <section hidden={tab !== 'flashcard'}>
            <FlashView key={set.id + ':' + round} {...common} active={tab === 'flashcard'} preset={preset}
              onReset={() => toast('Đặt lại tiến độ ở từng bộ (tab Lịch sử của bộ).')} />
          </section>
        )}
        <section hidden={tab !== 'quiz'}>
          <LearnView key={set.id + ':' + round} {...common} active={tab === 'quiz'} />
        </section>
        <section hidden={tab !== 'test'}>
          <TestView key={set.id + ':' + round} {...common} active={tab === 'test'} studyCards={studyCards} />
        </section>
      </main>
    </div>
  );
}
