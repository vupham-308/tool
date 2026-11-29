import { useEffect, useState } from 'react';
import { fmtDateTime, isChoice } from './utils.js';

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);

/**
 * History of study rounds (signed in only): every progress reset, the server saves the current round as one entry.
 * The history belongs only to the person viewing it.
 */
export default function HistoryView({ set, api, active, onReset, toast }) {
  const [rounds, setRounds] = useState(null);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState(null);       // { round, progress } being viewed
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    api.rounds(set.id).then((r) => { if (!stop) { setRounds(r); setErr(''); } }, (e) => { if (!stop) setErr(e.message); });
    return () => { stop = true; };
  }, [active, api, set.id, tick]);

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
