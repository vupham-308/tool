import { useEffect, useRef, useState } from 'react';
import { ConfirmTwiceBtn, PickActions, TestResult, makeQ, testFromServer } from './TestView.jsx';
import { fmtDateTime, fmtDuration, isChoice } from './utils.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const level = (p) => (p >= 80 ? 'good' : p >= 50 ? 'warn' : 'bad');

/** Right / wrong / not done, as one bar (widths out of total). */
function SplitBar({ total, answered, correct }) {
  const w = (n) => (total ? (Math.max(0, n) / total) * 100 : 0) + '%';
  return (
    <div className="split-bar" role="img" aria-label={`Đúng ${correct}, sai ${answered - correct}, chưa làm ${total - answered} trên ${total} câu`}>
      <i className="ok" style={{ width: w(correct) }} />
      <i className="no" style={{ width: w(answered - correct) }} />
    </div>
  );
}

/**
 * One finished test / round: score (coloured by level), title, when, the bar, the numbers.
 * score: % shown on the left; base: what it is out of (the whole test, or the answered questions of a round).
 */
function HistRow({ title, when, total, answered, correct, score, onClick, label, checked }) {
  const picking = checked !== undefined;   // choosing rows to delete: a click selects instead of opening
  return (
    <button type="button" className={'hist-row' + (picking ? ' picking' : '') + (checked ? ' checked' : '')}
      aria-pressed={picking ? checked : undefined} title={picking ? (checked ? 'Bỏ chọn' : 'Chọn') : label} onClick={onClick}>
      {picking && <span className="hist-check" aria-hidden="true">{checked ? '✓' : ''}</span>}
      <span className={'hist-score ' + level(score)}><b className="mono">{score}</b><small>%</small></span>
      <span className="hist-main">
        <span className="hist-title"><b>{title}</b><span className="muted">{when}</span></span>
        <SplitBar total={total} answered={answered} correct={correct} />
        <span className="hist-stats">
          <span><i className="dot ok" />Đúng <b className="mono">{correct}</b></span>
          <span><i className="dot no" />Sai <b className="mono">{answered - correct}</b></span>
          <span><i className="dot" />Chưa làm <b className="mono">{total - answered}</b></span>
        </span>
      </span>
      {!picking && <span className="hist-go" aria-hidden="true">›</span>}
    </button>
  );
}

/**
 * One list of the history (handed-in tests / study rounds) with "Chọn để xoá": pick rows (or "Chọn tất cả"), then
 * delete them (2 clicks). row(item, i, checked, onClick) draws one row.
 */
function HistSection({ title, items, empty, row, onDelete }) {
  const [sel, setSel] = useState(null);   // null: not choosing; else the ids chosen
  const [busy, setBusy] = useState(false);
  const allRef = useRef(null);
  const ids = (items || []).map((x) => x.id);
  const chosen = sel ? ids.filter((x) => sel.has(x)) : [];
  const all = ids.length > 0 && chosen.length === ids.length;
  useEffect(() => { if (allRef.current) allRef.current.indeterminate = chosen.length > 0 && !all; });
  useEffect(() => { if (sel && !ids.length) setSel(null); }, [sel, ids.length]);
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const remove = async () => {
    setBusy(true);
    try { await onDelete(chosen); setSel(null); } catch { /* shown as a toast, the choice is kept */ } finally { setBusy(false); }
  };
  return (
    <>
      <div className="history-bar">
        <h3 className="history-h">{title} {ids.length > 0 && <span className="count">{ids.length}</span>}</h3>
        {ids.length > 0 && (sel ? (
          <div className="history-tools">
            <label className="check-all">
              <input ref={allRef} type="checkbox" checked={all} onChange={() => setSel(all ? new Set() : new Set(ids))} />
              Chọn tất cả
            </label>
            <ConfirmTwiceBtn onConfirm={remove} disabled={busy || !chosen.length} armedText={'Bấm lần nữa để xoá ' + chosen.length + ' mục'}>
              Xoá {chosen.length || ''} mục
            </ConfirmTwiceBtn>
            <button className="btn sm" type="button" onClick={() => setSel(null)}>Huỷ</button>
          </div>
        ) : (
          <button className="btn sm" type="button" onClick={() => setSel(new Set())}>Chọn để xoá</button>
        ))}
      </div>
      {items && !items.length && <p className="muted">{empty}</p>}
      {items && items.length > 0 && (
        <ul className="rounds">
          {items.map((x, i) => (
            <li key={x.id} className={sel?.has(x.id) ? 'checked' : ''}>
              {row(x, i, sel ? sel.has(x.id) : undefined, sel ? () => toggle(x.id) : undefined)}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * History (signed in only), only of the person viewing it:
 *  - handed-in tests ("Kiểm tra"): score, time, each question with the answer given;
 *  - study rounds: every progress reset, the server saves the current round as one entry.
 */
/** A finished study round (GET …/rounds/{r}) as shown by TestResult: its answered questions still in the set, in answer order. */
function roundToT(progress, cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const qs = [];
  let gone = 0;
  Object.entries(progress).forEach(([qid, p], pos) => {
    const c = byId.get(qid);
    if (!c) { gone++; return; }
    const q = isChoice(c)
      ? makeQ(c, { type: 'choice' }, pos, cards, false, p.selected || [], p.answeredAt)
      : { pos, at: p.answeredAt, card: c, type: 'flash', dir: 'k2a', prompt: c.k, answer: c.a, user: true };
    qs.push({ ...q, ok: !!p.isCorrect });
  });
  return { T: { qs, submitted: true, durationMs: null, types: [], dir: 'mix' }, gone };
}

const ALL_TYPES = ['mc', 'tf', 'written'];

export default function HistoryView({ set, api, active, onReset, toast, studyCards, onRetest, onNewTest, onRestore, onFlag, again, onDetail }) {
  const [rounds, setRounds] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);       // { round, T, gone }: a finished study round opened as a full page
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [tests, setTests] = useState(null);
  const [review, setReview] = useState(null);      // { test, T }: a handed-in test opened as a full page

  // A test / round opened as a page: the tab bar's first button becomes "← Lịch sử" (back to the lists)
  const detail = !!(review || open);
  useEffect(() => { onDetail?.(detail); }, [detail, onDetail]);
  useEffect(() => () => onDetail?.(false), [onDetail]);

  // "Lịch sử" tab clicked again, or "← Lịch sử" in the tab bar: back to the lists
  useEffect(() => {
    if (!again) return;
    setReview(null);
    setOpen(null);
    window.scrollTo({ top: 0 });
  }, [again]);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    api.rounds(set.id).then((r) => { if (!stop) { setRounds(r); setErr(''); } }, (e) => { if (!stop) setErr(e.message); });
    api.tests(set.id).then((r) => { if (!stop) setTests(r); }, (e) => { if (!stop) setErr(e.message); });
    return () => { stop = true; };
  }, [active, api, set.id, tick]);

  /** Opens a handed-in test as the result page of "Kiểm tra" (score, every question with its answer). */
  const showTest = async (t, no) => {
    try {
      const T = testFromServer(await api.test(set.id, t.id), set.cards);
      if (!T) { toast('Các câu của bài này không còn trong bộ.'); return; }
      setReview({ test: t, no, T });
      window.scrollTo({ top: 0 });
    } catch (e) {
      toast(e.message);
    }
  };

  /** "Tính là đúng" for a typed answer, from the opened test. */
  const accept = (i) => {
    const q = review.T.qs[i];
    setReview((r) => ({ ...r, T: { ...r.T, qs: r.T.qs.map((x, j) => (j === i ? { ...x, ok: true, near: null } : x)) } }));
    api.testAccept(set.id, review.test.id, q.pos).then(() => setTick((t) => t + 1), (e) => toast(e.message));
  };

  if (review) {
    const { test: t, no, T } = review;
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <TestResult
          T={T}
          onOverride={accept}
          onFlag={onFlag}
          eyebrow={'Bài ' + no + ' · ' + fmtDateTime(t.submittedAt)}
          navTitle={<><p className="eyebrow">Bài kiểm tra {no}</p><h2 className="qnav-set" title={set.name}>{set.name}</h2></>}
        >
          <PickActions qs={T.qs} busy={busy} setBusy={setBusy} toast={toast} label={'Bài ' + no} studyCards={studyCards}
            onRetest={onRetest && ((keys) => onRetest(keys, { types: T.types.length ? T.types : ALL_TYPES, dir: T.dir }))} />
          {onNewTest && <button className="btn" type="button" onClick={onNewTest}>Tạo bài mới</button>}
        </TestResult>
      </div>
    );
  }

  if (open) {
    const { round: r, T, gone } = open;
    const run = (fn) => async () => {
      setBusy(true);
      try { await fn(); } catch (e) { toast(e.message); } finally { setBusy(false); }
    };
    if (!T.qs.length) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p className="panel muted">Các câu của lượt {r.roundNo} không còn trong bộ.</p>
        </div>
      );
    }
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <TestResult
          T={T}
          onFlag={onFlag}
          eyebrow={'Lượt ' + r.roundNo + ' · ' + fmtDateTime(r.startedAt) + ' – ' + fmtDateTime(r.resetAt) + (gone ? ' · ' + gone + ' câu đã bị xoá khỏi bộ' : '')}
          navTitle={<><p className="eyebrow">Lượt làm bài {r.roundNo}</p><h2 className="qnav-set" title={set.name}>{set.name}</h2></>}
        >
          <PickActions qs={T.qs} busy={busy} setBusy={setBusy} toast={toast} label={'Lượt ' + r.roundNo} studyCards={studyCards}
            onRetest={onRetest && ((keys) => onRetest(keys, { types: ALL_TYPES, dir: 'mix' }))} />
          {onRestore && (
            <button className="btn" type="button" disabled={busy}
              title="Tiến độ đang học được lưu vào lịch sử thành một lượt mới, rồi các câu trả lời của lượt này thành tiến độ hiện tại"
              onClick={run(async () => {
                await onRestore(r.id);
                toast('Đã thay tiến độ hiện tại bằng lượt ' + r.roundNo + ' (tiến độ trước đó đã lưu vào lịch sử)');
                setOpen(null);
                setTick((t) => t + 1);
              })}>
              Thay tiến độ hiện tại bằng lượt làm bài này
            </button>
          )}
        </TestResult>
      </div>
    );
  }

  const known = set.cards.filter((c) => c.known).length;
  const answeredNow = set.cards.filter((c) => c.answered || c.known).length;

  const endRound = async () => {
    setBusy(true);
    try {
      await onReset();
      setOpen(null);
      setTick((t) => t + 1);
    } catch (e) {
      toast(e.message);
    } finally {
      setBusy(false);
    }
  };

  /** Deletes the chosen tests / rounds from the history (for good), then reloads the lists. */
  const deleteMany = async (call, ids, what) => {
    try {
      const r = await call(set.id, ids);
      toast('Đã xoá ' + (r?.deleted ?? ids.length) + ' ' + what + ' khỏi lịch sử');
      setTick((t) => t + 1);
    } catch (e) {
      toast(e.message);
      throw e;
    }
  };

  /** Opens a finished study round as a result page (every answered question, right / wrong). */
  const show = async (r) => {
    try {
      const d = await api.round(set.id, r.id);
      setOpen({ round: d.round, ...roundToT(d.progress, set.cards) });
      window.scrollTo({ top: 0 });
    } catch (e) {
      toast(e.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel history-now">
        <div>
          <p className="eyebrow">Lượt đang học</p>
          <h3 style={{ fontSize: 18, marginTop: 4 }}>Đã thuộc / đang đúng <span className="mono">{known} / {set.cards.length}</span> câu</h3>
          <SplitBar total={set.cards.length} answered={answeredNow} correct={known} />
          <span className="hist-stats">
            <span><i className="dot ok" />Đúng <b className="mono">{known}</b></span>
            <span><i className="dot no" />Sai <b className="mono">{answeredNow - known}</b></span>
            <span><i className="dot" />Chưa làm <b className="mono">{set.cards.length - answeredNow}</b></span>
          </span>
          <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>
            Kết thúc lượt sẽ lưu kết quả hiện tại vào lịch sử rồi bắt đầu lượt mới (giống nút “Đặt lại tiến độ”).
          </p>
        </div>
        <button className="btn" type="button" disabled={busy || !answeredNow} onClick={endRound}>Kết thúc lượt này</button>
      </div>

      {err && <p className="status err" role="alert">{err}</p>}

      <HistSection
        title="Bài kiểm tra đã nộp" items={tests} onDelete={(ids) => deleteMany(api.testDeleteMany, ids, 'bài kiểm tra')}
        empty="Chưa nộp bài kiểm tra nào. Bài nộp ở tab Kiểm tra sẽ hiện ở đây."
        row={(t, i, checked, pick) => (
          <HistRow title={'Bài ' + (tests.length - i)} when={fmtDateTime(t.submittedAt) + ' · ' + fmtDuration(t.durationMs)} label="Xem lại bài này"
            total={t.totalQuestions} answered={t.answeredCount} correct={t.correctCount} score={pct(t.correctCount, t.totalQuestions)}
            checked={checked} onClick={pick || (() => showTest(t, tests.length - i))} />
        )}
      />

      <HistSection
        title="Lượt Làm bài" items={rounds} onDelete={(ids) => deleteMany(api.deleteRounds, ids, 'lượt làm bài')}
        empty="Chưa có lượt nào kết thúc. Mỗi lần đặt lại tiến độ, kết quả lượt cũ sẽ hiện ở đây."
        row={(r, i, checked, pick) => (
          <HistRow title={'Lượt ' + r.roundNo} when={fmtDateTime(r.startedAt) + ' – ' + fmtDateTime(r.resetAt)}
            label="Xem các câu của lượt này" total={r.totalQuestions} answered={r.answeredCount} correct={r.correctCount}
            score={pct(r.correctCount, r.answeredCount)} checked={checked} onClick={pick || (() => show(r))} />
        )}
      />
    </div>
  );
}
