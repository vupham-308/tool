import { useEffect, useState } from 'react';
import FlashView from './FlashView.jsx';
import LearnView from './LearnView.jsx';
import TestView from './TestView.jsx';
import HistoryView from './HistoryView.jsx';
import SubsetPicker from './SubsetPicker.jsx';
import { FlagBtn } from './QuestionNav.jsx';
import { answerText, wrongSubsetName } from './utils.js';

const TABS = {
  FLASHCARD: [['flashcard', 'Thẻ ghi nhớ'], ['quiz', 'Trắc nghiệm'], ['test', 'Kiểm tra'], ['cards', 'Danh sách thẻ'], ['history', 'Lịch sử']],
  QUIZ: [['quiz', 'Làm bài'], ['test', 'Kiểm tra'], ['cards', 'Danh sách câu hỏi'], ['history', 'Lịch sử']],
};

/**
 * A subset ("bộ con"), opened from its parent (#sub/<id>/<tab>). Studied like a set, with its own progress, flags
 * and history; its questions come from the parent and are not edited here (only which ones are in it).
 */
export default function SubsetView({ ctrl, id, tab, onTab, onBack, toast, confirm, unit }) {
  const s = ctrl.subs.get(id);
  const [round, setRound] = useState(0);
  const [preset, setPreset] = useState(null);
  const [testReq, setTestReq] = useState(null);   // a test asked for from "Lịch sử", handed to the Kiểm tra tab
  const [tabAgain, setTabAgain] = useState(0);   // the shown tab clicked again: "Lịch sử" goes back to its list
  const [histDetail, setHistDetail] = useState(false);   // "Lịch sử" shows one test / round: back button = "← Lịch sử"

  useEffect(() => { if (!s || (!s.loaded && !s.loading && !s.loadError)) ctrl.loadSubset(id); }, [ctrl, id, s]);

  if (!s || (!s.loaded && !s.loadError)) return <p className="muted">Đang tải bộ con…</p>;
  if (!s.loaded) {
    return (
      <div className="panel empty">
        <p className="status err" style={{ margin: 0 }}>{s.loadError}</p>
        <div className="actions" style={{ justifyContent: 'center' }}>
          {!s.gone && <button className="btn" type="button" onClick={() => ctrl.loadSubset(id)}>Thử lại</button>}
          <button className="btn" type="button" onClick={onBack}>← Quay lại</button>
        </div>
      </div>
    );
  }

  const kind = s.kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD';
  const tabs = TABS[kind];
  const view = tabs.some(([t]) => t === tab) ? tab : tabs[0][0];
  const go = (t) => onTab('sub/' + id + '/' + t);
  const restart = () => { setPreset(null); setRound((r) => r + 1); };
  const reset = async (save = true) => {
    await ctrl.resetProgress(s, save);
    restart();
    toast(save ? 'Đã lưu lượt này vào lịch sử của bộ con và đặt lại tiến độ' : 'Đã đặt lại tiến độ của bộ con (không lưu vào lịch sử)');
  };
  const common = {
    set: s, commit: () => ctrl.commitProgress([s]), onTab: (t) => { if (tabs.some(([x]) => x === t)) go(t); },
    toast, editable: false, kind, onFlag: (c) => ctrl.toggleFlag(c), navHead: null,
  };
  /** "Ôn câu sai bằng thẻ" after a test: a new subset of the parent with the wrong questions, opened right away. */
  const studyCards = async (keys, label) => {
    const ids = keys.map((k) => s.sources[k]).filter(Boolean);   // item ids of this subset -> the parent's question ids
    const n = await ctrl.createSubset(s.parentId, wrongSubsetName(label), ids);
    toast('Đã tạo bộ con “' + n.name + '” (' + n.cards.length + ' ' + unit + ')');
    onTab('sub/' + n.id);
  };
  const onRetest = (keys, { types, dir }) => { setTestReq((r) => ({ mode: 'retry', keys, types, dir, n: (r?.n ?? 0) + 1 })); go('test'); };
  const restoreRound = async (roundId) => { await ctrl.restoreRound(s, roundId); restart(); };
  const onNewTest = () => { setTestReq((r) => ({ mode: 'new', n: (r?.n ?? 0) + 1 })); go('test'); };
  const known = s.cards.filter((c) => c.known).length;
  const total = s.cards.length;
  const answered = s.cards.filter((c) => c.answered).length;
  const navTitle = (
    <>
      <p className="eyebrow">Bộ con của “{s.parentName}” · {total} {unit}</p>
      <h2 className="qnav-set" title={s.name}>{s.name}</h2>
    </>
  );
  common.navHead = (
    <>
      {navTitle}
      <div className="mastery">
        {kind === 'QUIZ' ? (
          <>
            <div className="row"><span>Đã trả lời</span><span className="mono">{answered} / {total}</span></div>
            <div className="bar answered"><i style={{ width: (total ? (answered / total) * 100 : 0) + '%' }} /></div>
          </>
        ) : (
          <>
            <div className="row"><span>Đã thuộc</span><span className="mono">{known} / {total}</span></div>
            <div className="bar"><i style={{ width: (total ? (known / total) * 100 : 0) + '%' }} /></div>
          </>
        )}
      </div>
    </>
  );

  return (
    <>
      <div className="set-tabs">
        {view === 'history' && histDetail
          ? <button className="btn sm back" type="button" onClick={() => setTabAgain((n) => n + 1)} title="Về danh sách lịch sử">← Lịch sử</button>
          : <button className="btn sm back" type="button" onClick={onBack} title="Về bộ cha">← Bộ cha</button>}
        <nav className="tabs" role="tablist" aria-label="Chế độ học">
          {tabs.map(([t, label]) => (
            <button key={t} className="tab" role="tab" type="button" aria-selected={view === t}
              onClick={() => { if (view === t) setTabAgain((n) => n + 1); go(t); }}>{label}</button>
          ))}
        </nav>
        {view !== 'quiz' && view !== 'test' && <span className="set-tabs-name" title={s.name}>{s.name}</span>}
      </div>
      <main>
        {kind === 'FLASHCARD' && (
          <section hidden={view !== 'flashcard'}>
            <FlashView key={s.id + ':' + round} {...common} active={view === 'flashcard'} preset={preset} onReset={reset} />
          </section>
        )}
        <section hidden={view !== 'quiz'}>
          <LearnView key={s.id + ':' + round} {...common} active={view === 'quiz'} onReset={reset} />
        </section>
        <section hidden={view !== 'test'}>
          <TestView key={s.id + ':' + round} {...common} navTitle={navTitle} api={ctrl.subApi} active={view === 'test'} studyCards={studyCards} request={testReq} />
        </section>
        {view === 'cards' && (
          <section>
            <SubsetCards ctrl={ctrl} s={s} unit={unit} toast={toast} confirm={confirm} onDeleted={onBack} onChanged={restart} />
          </section>
        )}
        <section hidden={view !== 'history'}>
          <HistoryView key={s.id} set={s} api={ctrl.subApi} active={view === 'history'} onReset={reset} toast={toast} studyCards={studyCards} onRetest={onRetest} onNewTest={onNewTest} onRestore={restoreRound} onFlag={common.onFlag} again={tabAgain} onDetail={setHistDetail} />
        </section>
      </main>
    </>
  );
}

/** The subset's questions (read-only), taking some out, changing the list / name, deleting the subset. */
function SubsetCards({ ctrl, s, unit, toast, confirm, onDeleted, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const parent = ctrl.store.sets.find((x) => x.id === s.parentId);
  const sourceIds = s.cards.map((c) => s.sources[c.id]).filter(Boolean);

  useEffect(() => { if (editing && parent && !parent.loaded && !parent.loading) ctrl.load(parent.id); }, [ctrl, editing, parent]);

  const save = async (name, ids) => {
    setBusy(true);
    try {
      await ctrl.updateSubset(s, name, ids);
      setEditing(false);
      onChanged();
      toast('Đã lưu bộ con');
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (c) => {
    if (s.cards.length <= 1) { toast('Bộ con cần ít nhất một ' + unit + '. Muốn bỏ hết thì xoá bộ con.'); return; }
    const ids = sourceIds.filter((q) => q !== s.sources[c.id]);
    await save(s.name, ids);
  };
  const del = async () => {
    const ok = await confirm({
      title: 'Xoá bộ con “' + s.name + '”?',
      message: 'Tiến độ, cờ và lịch sử của bộ con bị xoá. Bộ cha không đổi.',
      confirmLabel: 'Xoá bộ con',
      danger: true,
    });
    if (!ok) return;
    try {
      await ctrl.deleteSubset(s);
      toast('Đã xoá bộ con');
      onDeleted();
    } catch (e) {
      toast(e.message);
    }
  };

  if (editing) {
    if (!parent) return <p className="status err">Không mở được bộ cha.</p>;
    if (!parent.loaded) return <p className="muted">Đang tải bộ cha…</p>;
    return (
      <SubsetPicker cards={parent.cards} initial={sourceIds} initialName={s.name} unit={unit} submitLabel="Lưu bộ con"
        busy={busy} onSubmit={save} onCancel={() => setEditing(false)} />
    );
  }

  return (
    <div className="subset-cards">
      <div className="panel subsets-head">
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Nội dung lấy từ bộ cha “{s.parentName}”: sửa {unit} ở bộ cha. Ở đây chỉ đổi danh sách {unit} và tên.
        </p>
        <div className="actions">
          <button className="btn" type="button" onClick={() => setEditing(true)}>Sửa danh sách / tên</button>
          <button className="btn danger" type="button" onClick={del}>Xoá bộ con</button>
        </div>
      </div>
      <ol className="subset-qs">
        {s.cards.map((c, i) => (
          <li key={c.id}>
            <span className="mono muted n">{i + 1}</span>
            <div className="body">
              <div className="t">{c.k}</div>
              <div className="muted a">{answerText(c)}</div>
            </div>
            <span className="side">
              {c.answered && <span className={'chip ' + (c.known ? 'good' : 'bad')}>{c.known ? 'đúng' : 'sai'}</span>}
              <FlagBtn card={c} onFlag={(x) => ctrl.toggleFlag(x)} />
              <button className="btn sm ghost" type="button" disabled={busy} onClick={() => remove(c)}>Bỏ khỏi bộ con</button>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
