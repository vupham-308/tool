import { useEffect, useState } from 'react';
import { fmtDateTime, fmtTime, isChoice } from './utils.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/**
 * History (signed in only), only of the person viewing it:
 *  - handed-in tests ("Kiểm tra"): score, time, each question with the answer given;
 *  - study rounds: every progress reset, the server saves the current round as one entry.
 */
export default function HistoryView({ set, api, active, onReset, toast }) {
  const [rounds, setRounds] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);       // { round, progress } being viewed
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const [tests, setTests] = useState(null);
  const [openTest, setOpenTest] = useState(null);   // test (with its answers) being viewed

  useEffect(() => {
    if (!active) return;
    let stop = false;
    api.rounds(set.id).then((r) => { if (!stop) { setRounds(r); setErr(''); } }, (e) => { if (!stop) setErr(e.message); });
    api.tests(set.id).then((r) => { if (!stop) setTests(r); }, (e) => { if (!stop) setErr(e.message); });
    return () => { stop = true; };
  }, [active, api, set.id, tick]);

  const showTest = async (t) => {
    if (openTest?.test.id === t.id) { setOpenTest(null); return; }
    try {
      setOpenTest(await api.test(set.id, t.id));
    } catch (e) {
      toast(e.message);
    }
  };

  const known = set.cards.filter((c) => c.known).length;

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

  const show = async (r) => {
    if (open?.round.id === r.id) { setOpen(null); return; }
    try {
      setOpen(await api.round(set.id, r.id));
    } catch (e) {
      toast(e.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="panel history-now">
        <div>
          <p className="eyebrow">Lượt đang học</p>
          <h3 style={{ fontSize: 18, marginTop: 4 }}>Đã thuộc / đang đúng {known} / {set.cards.length} câu</h3>
          <p className="muted" style={{ margin: '4px 0 0', fontSize: 14 }}>
            Kết thúc lượt sẽ lưu kết quả hiện tại vào lịch sử rồi bắt đầu lượt mới (giống nút “Đặt lại tiến độ”).
          </p>
        </div>
        <button className="btn" type="button" disabled={busy || !known} onClick={endRound}>Kết thúc lượt này</button>
      </div>

      {err && <p className="status err" role="alert">{err}</p>}

      <h3 className="history-h">Bài kiểm tra đã nộp</h3>
      {tests && !tests.length && <p className="muted">Chưa nộp bài kiểm tra nào. Bài nộp ở tab Kiểm tra sẽ hiện ở đây.</p>}
      {tests && tests.length > 0 && (
        <ul className="rounds">
          {tests.map((t, i) => (
            <li key={t.id} className={openTest?.test.id === t.id ? 'open' : ''}>
              <button type="button" className="round-head" aria-expanded={openTest?.test.id === t.id} onClick={() => showTest(t)}>
                <span className="round-no">Bài {tests.length - i}</span>
                <span className="muted">{fmtDateTime(t.submittedAt)} · {fmtTime(t.durationMs)}</span>
                <span>Đã làm <b className="mono">{t.answeredCount}/{t.totalQuestions}</b></span>
                <span>Đúng <b className="mono">{t.correctCount}/{t.totalQuestions}</b> <span className="muted">({pct(t.correctCount, t.totalQuestions)}%)</span></span>
              </button>
              {openTest?.test.id === t.id && <TestDetail set={set} answers={openTest.answers} />}
            </li>
          ))}
        </ul>
      )}

      <h3 className="history-h">Lượt Làm bài</h3>
      {rounds && !rounds.length && <p className="muted">Chưa có lượt nào kết thúc. Mỗi lần đặt lại tiến độ, kết quả lượt cũ sẽ hiện ở đây.</p>}
      {rounds && rounds.length > 0 && (
        <ul className="rounds">
          {rounds.map((r) => (
            <li key={r.id} className={open?.round.id === r.id ? 'open' : ''}>
              <button type="button" className="round-head" aria-expanded={open?.round.id === r.id} onClick={() => show(r)}>
                <span className="round-no">Lượt {r.roundNo}</span>
                <span className="muted">{fmtDateTime(r.startedAt)} – {fmtDateTime(r.resetAt)}</span>
                <span>Đã làm <b className="mono">{r.answeredCount}/{r.totalQuestions}</b></span>
                <span>Đúng <b className="mono">{r.correctCount}</b> <span className="muted">({pct(r.correctCount, r.answeredCount)}%)</span></span>
              </button>
              {open?.round.id === r.id && <RoundDetail set={set} progress={open.progress} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RoundDetail({ set, progress }) {
  const byId = new Map(set.cards.map((c) => [c.id, c]));
  const items = Object.entries(progress);
  if (!items.length) return <p className="muted" style={{ padding: '0 16px 12px' }}>Không có câu nào.</p>;
  return (
    <ol className="round-detail">
      {items.map(([qid, p]) => {
        const c = byId.get(qid);
        let picked = null;
        if (c && isChoice(c) && p.selected) {
          picked = p.selected.map((id) => c.options.find((o) => o.id === id)?.text).filter(Boolean).join(' · ') || '(không chọn)';
        }
        return (
          <li key={qid}>
            <span className={'chip ' + (p.isCorrect ? 'good' : 'bad')}>{p.isCorrect ? (c && !isChoice(c) ? 'Thuộc' : 'Đúng') : (c && !isChoice(c) ? 'Chưa thuộc' : 'Sai')}</span>
            <span className="rd-q">{c ? c.k : <i className="muted">(câu đã bị xoá hoặc sửa khỏi bộ)</i>}</span>
            {picked && <span className="muted rd-pick">Đã chọn: {picked}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/** The answer given, as text (null = blank). */
function answerLabel(a, c, cards) {
  if (a.answer == null) return null;
  if (a.type === 'choice') return (a.answer || []).map((id) => c?.options?.find((o) => o.id === id)?.text).filter(Boolean).join(' · ') || null;
  if (a.type === 'mc') {
    const p = cards.find((x) => x.key === a.answer);
    return p ? (a.dir === 'k2a' ? p.a : p.k) : null;
  }
  if (a.type === 'tf') return a.answer ? 'Đúng' : 'Sai';
  return String(a.answer);
}

function TestDetail({ set, answers }) {
  const byId = new Map(set.cards.map((c) => [c.id, c]));
  if (!answers.length) return <p className="muted" style={{ padding: '0 16px 12px' }}>Không có câu nào.</p>;
  return (
    <ol className="round-detail">
      {answers.map((a) => {
        const c = byId.get(a.questionId);
        const given = answerLabel(a, c, set.cards);
        const prompt = c && (a.type === 'choice' || a.dir === 'k2a' ? c.k : c.a);
        return (
          <li key={a.position}>
            <span className={'chip ' + (a.isCorrect ? 'good' : 'bad')}>{a.isCorrect ? 'Đúng' : given == null ? 'Bỏ trống' : 'Sai'}</span>
            <span className="rd-q">{c ? prompt : <i className="muted">(câu đã bị xoá khỏi bộ)</i>}</span>
            {given != null && <span className="muted rd-pick">Đã trả lời: {given}</span>}
          </li>
        );
      })}
    </ol>
  );
}
