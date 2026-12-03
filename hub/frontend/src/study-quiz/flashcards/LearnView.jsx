import { useEffect, useRef, useState } from 'react';
import EmptyState from './EmptyState.jsx';
import Extras from './Extras.jsx';
import QuestionNav, { FlagBtn } from './QuestionNav.jsx';
import { answerText, buildOptions, fmtTime, gradeChoice, isChoice, isTyping, readAutoNext, readShuffle, readWrongMode, shuffle, writeAutoNext, writeShuffle, writeWrongMode, AUTONEXT_CHOICES } from './utils.js';

/**
 * Quiz: Key - Answer cards get 4 generated options from other cards; CHOICE questions use their own options
 * (multi-select: tick then press Check).
 * A wrong answer, setting "Câu trả lời sai":
 *   retry: asked again later: at a random place among the questions left (shuffle on) or after them (shuffle off);
 *   skip:  not asked again; the round ends when every question has been shown once.
 * Going back (← / sidebar) to a question already answered shows the answer given there, without grading it again.
 */
export default function LearnView({ set, commit, active, onTab, kind, onFlag, navHead }) {
  const [L, setL] = useState(null);
  const [mix, setMix] = useState(() => readShuffle(kind));   // { q: shuffle question order, opts: shuffle answers }
  const [autoNext, setAutoNext] = useState(readAutoNext);   // ms after a right answer, 0 = off
  const [wrongMode, setWrongMode] = useState(readWrongMode); // 'retry' | 'skip'
  const [showSettings, setShowSettings] = useState(false);  // the ⚙ settings panel
  const settingsRef = useRef(null);
  // Close the settings popover on a click outside it / Esc
  useEffect(() => {
    if (!showSettings) return undefined;
    const onDown = (e) => { if (!settingsRef.current?.contains(e.target)) setShowSettings(false); };
    const onKey = (e) => { if (e.key === 'Escape') setShowSettings(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [showSettings]);
  const nextBtn = useRef(null);
  const byKey = (key) => set.cards.find((c) => c.key === key);

  const withOpts = (state, m = mix) => {
    const head = state.queue.length ? byKey(state.queue[0]) : null;
    let opts = [];
    if (head) opts = isChoice(head) ? (m.opts ? shuffle(head.options) : [...head.options]) : buildOptions(head, state.dir === 'k2a' ? 'a' : 'k', set.cards);
    return { ...state, answered: false, review: false, pick: null, picks: [], opts };
  };
  // flagOnly: study only the flagged questions (kept between restarts until turned off)
  const start = (dir, flagOnly = L?.flagOnly && set.cards.some((c) => c.flagged), m = mix) => {
    const order = set.cards.filter((c) => !flagOnly || c.flagged).map((c) => c.key);
    const ids = m.q ? shuffle(order) : order;
    setL(withOpts({ dir: dir || (L && L.dir) || 'k2a', order, flagOnly: !!flagOnly, queue: ids, total: ids.length,
      mastered: [], missed: {}, answers: {}, started: Date.now() }, m));
  };

  /** Put a wrong question back in the queue (after the one on screen): random place when shuffling, else at the end. */
  const queueRetry = (queue, key, shuffled = mix.q) => {
    if (queue.slice(1).includes(key)) return queue;
    const at = shuffled ? 1 + Math.floor(Math.random() * queue.length) : queue.length;
    return [...queue.slice(0, at), key, ...queue.slice(at)];
  };
  /** Questions whose latest answer is wrong (the ones a retry is for). */
  const wrongKeys = (s) => Object.keys(s.answers || {}).filter((k) => !s.answers[k].lastOk);
  /** Switch "Câu trả lời sai" mid-round: drop the retries waiting in the queue, or add the missing ones. */
  const applyWrongMode = (s, mode) => {
    if (!s.queue.length) return s;
    const head = s.queue[0];
    const rest = s.queue.slice(1);
    if (mode === 'skip') return { ...s, queue: [head, ...rest.filter((k) => !s.answers?.[k])] };
    let queue = s.queue;
    for (const k of wrongKeys(s)) if (!(k === head && !s.answered)) queue = queueRetry(queue, k);
    return { ...s, queue };
  };

  // Start when the tab is first opened (so the timer counts from when studying really starts)
  // Key - Answer cards borrow wrong options from each other (need 2+); multiple-choice questions have their own
  const canStart = set.cards.length >= 2 || (set.cards.length === 1 && isChoice(set.cards[0]));
  useEffect(() => { if (active && !L && canStart) start(); });

  const finish = (c, ok, picked) => {
    const next = { ...L, answered: true, lastOk: ok, pick: picked, missed: { ...L.missed }, queue: L.queue.slice(),
      answers: { ...L.answers, [c.key]: { pick: picked, lastOk: ok, opts: L.opts } } };
    if (ok) {
      if (!next.mastered.includes(c.key)) next.mastered = [...next.mastered, c.key];
    } else {
      next.missed[c.key] = (next.missed[c.key] || 0) + 1;
      if (wrongMode === 'retry') next.queue = queueRetry(next.queue, c.key);
    }
    if (isChoice(c)) {
      c.selected = picked;
      c.known = ok;
    } else if (ok) {
      if (!L.missed[c.key]) c.known = true;
    } else {
      c.known = false;
    }
    commit();
    setL(next);
  };

  const choose = (i) => {
    if (!L || L.answered || !L.queue.length || !L.opts[i]) return;
    const c = byKey(L.queue[0]);
    const o = L.opts[i];
    if (!isChoice(c)) { finish(c, o.id === c.key, o.id); return; }
    if (!c.multi) { finish(c, gradeChoice(c, [o.id]), [o.id]); return; }
    const picks = L.picks.includes(o.id) ? L.picks.filter((x) => x !== o.id) : [...L.picks, o.id];
    // Several right answers: graded by itself once as many options as right answers are picked (no "Kiểm tra" button)
    if (picks.length >= c.correct.length) { finish(c, gradeChoice(c, picks), picks); return; }
    setL({ ...L, picks });
  };
  const check = () => {
    const c = byKey(L.queue[0]);
    if (L.answered || !L.picks.length) return;
    finish(c, gradeChoice(c, L.picks), L.picks);
  };
  // hist: questions already shown, newest last (for the ← button), with the answer given there (null = skipped)
  const pushHist = (s) => (s.queue.length
    ? [...(s.hist || []), { key: s.queue[0], ans: s.answered ? { pick: s.pick, lastOk: s.lastOk, opts: s.opts } : null }].slice(-500)
    : s.hist || []);
  const advance = () => setL((s) => withOpts({ ...s, hist: pushHist(s), queue: s.queue.slice(1) }));
  /** →: answered = go on (like "Tiếp tục"); not answered = skip it for now (it comes back at the end). */
  const goNext = () => setL((s) => {
    if (!s.queue.length) return s;
    if (s.answered) return withOpts({ ...s, hist: pushHist(s), queue: s.queue.slice(1) });
    if (s.queue.length < 2) return s;
    return withOpts({ ...s, hist: pushHist(s), queue: [...s.queue.slice(1), s.queue[0]] });
  });
  /**
   * ←: back to the question shown before; the one on screen stays in the round.
   * Answered there: shown again as answered (your pick + the right answer), nothing is graded again; a wrong one
   * stays queued for its retry. Skipped there: asked now.
   */
  const goPrev = () => setL((s) => {
    const hist = [...(s.hist || [])];
    const entry = hist.pop();
    if (!entry) return s;
    const rest = s.answered ? s.queue.slice(1) : s.queue;
    if (entry.ans) return { ...s, hist, queue: [entry.key, ...rest], answered: true, review: true, picks: [], ...entry.ans };
    return withOpts({ ...s, hist, queue: [entry.key, ...rest.filter((k) => k !== entry.key)] });
  });
  // Shuffle on / off mid-round: only the questions still to do change order; the one on screen and the answers given stay
  const reorder = (state, shuffled) => {
    const keep = state.queue.length ? 1 : 0;   // the question on screen (answered or not)
    const head = state.queue.slice(0, keep);
    const rest = state.queue.slice(keep);
    const pos = new Map(state.order.map((k, i) => [k, i]));
    // Shuffled: retries are mixed in with the rest; in order: they wait after the new questions, in their order
    if (shuffled) return { ...state, queue: [...head, ...shuffle(rest)] };
    const fresh = rest.filter((k) => !state.answers?.[k]);
    const again = rest.filter((k) => state.answers?.[k]);
    return { ...state, queue: [...head, ...fresh.sort((a, b) => pos.get(a) - pos.get(b)), ...again] };
  };
  // Sidebar: go to a question now. Already answered: shown with the answer given (a pending retry stays queued);
  // not answered yet: asked now.
  const jump = (key) => setL((s) => {
    if (s.queue[0] === key) return s;
    const rest = s.answered ? s.queue.slice(1) : s.queue;
    const hist = pushHist(s);
    const ans = s.answers?.[key];
    if (ans) return { ...s, hist, queue: [key, ...rest], answered: true, review: true, picks: [], ...ans };
    return withOpts({ ...s, hist, queue: [key, ...rest.filter((k) => k !== key)] });
  });

  useEffect(() => { if (L && L.answered) nextBtn.current?.focus({ preventScroll: true }); }, [L]);

  // Right answer + auto-next on: go on by itself (a wrong answer always waits, so the correction can be read)
  useEffect(() => {
    if (!active || !L?.answered || !L.lastOk || L.review || !autoNext) return undefined;
    const t = setTimeout(advance, autoNext);
    return () => clearTimeout(t);
  }, [active, L, autoNext]);

  // Keys 1–9 pick an option, Enter checks / goes to the next question
  useEffect(() => {
    if (!active || !L) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (/^[1-9]$/.test(e.key)) choose(+e.key - 1);
      else if ((e.key === 'f' || e.key === 'F') && onFlag && L.queue.length) { const c = byKey(L.queue[0]); if (c) onFlag(c); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goNext(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev(); }
      else if (e.key === 'Enter' && !e.target.closest('button')) {
        e.preventDefault();
        if (L.answered) advance(); else check();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!set.cards.length) return <EmptyState message="Bộ thẻ đang trống" onTab={onTab} />;
  if (!canStart) return <EmptyState message="Cần ít nhất 2 thẻ để làm trắc nghiệm" onTab={onTab} />;
  if (!L) return null;

  const pct = L.total ? (L.mastered.length / L.total) * 100 : 0;
  const flaggedN = set.cards.filter((x) => x.flagged).length;
  const nav = (
    <QuestionNav
      head={navHead}
      onJump={jump}
      items={L.order.map((key, i) => {
        const x = byKey(key);
        return {
          id: key, n: i + 1, flagged: !!x?.flagged, current: L.queue[0] === key,
          state: L.mastered.includes(key) ? 'right' : L.missed[key] ? 'wrong' : 'todo',
        };
      })}
    />
  );
  const head = (
    <>
      <div className="learn-head">
        <span className="learn-head-l">
          <span className="settings-wrap" ref={settingsRef}>
            <button className={'icon-btn' + (showSettings ? ' on' : '')} type="button" aria-expanded={showSettings}
              aria-controls="learnSettings" title="Cài đặt làm bài" onClick={() => setShowSettings(!showSettings)}>
              <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>
              <span className="sr">Cài đặt làm bài</span>
            </button>
            {showSettings && (
              <div className="learn-settings" id="learnSettings" role="dialog" aria-label="Cài đặt làm bài">
                {/* Direction only matters for Key - Answer cards (hidden for a set of multiple-choice questions only) */}
                {kind !== 'QUIZ' && set.cards.some((x) => !isChoice(x)) && (
                  <div className="set-row col">
                    <span className="set-lbl">Chiều hỏi</span>
                    <span className="seg">
                      <button type="button" aria-pressed={L.dir === 'k2a'} onClick={() => start('k2a')}>Key → đáp án</button>
                      <button type="button" aria-pressed={L.dir === 'a2k'} onClick={() => start('a2k')}>Đáp án → Key</button>
                    </span>
                  </div>
                )}
                <Switch label="Xáo câu hỏi" hint="Chỉ đổi thứ tự các câu chưa làm" on={mix.q}
                  onChange={() => { const m = { ...mix, q: !mix.q }; setMix(m); writeShuffle(kind, m); setL((x) => reorder(x, m.q)); }} />
                <Switch label="Xáo đáp án" on={mix.opts}
                  onChange={() => { const m = { ...mix, opts: !mix.opts }; setMix(m); writeShuffle(kind, m); setL((x) => (x.answered ? x : withOpts(x, m))); }} />
                <div className="set-row col">
                  <span className="set-lbl">Câu trả lời sai</span>
                  <span className="seg">
                    {[['retry', 'Tự động hỏi lại'], ['skip', 'Bỏ qua']].map(([v, label]) => (
                      <button key={v} type="button" aria-pressed={wrongMode === v}
                        onClick={() => { setWrongMode(v); writeWrongMode(v); setL((x) => applyWrongMode(x, v)); }}>{label}</button>
                    ))}
                  </span>
                  <span className="set-hint">
                    {wrongMode === 'skip'
                      ? 'Không hỏi lại câu sai; làm hết một lượt là kết thúc.'
                      : mix.q ? 'Câu sai được hỏi lại ở vị trí ngẫu nhiên trong các câu còn lại.' : 'Câu sai được hỏi lại sau khi làm hết các câu mới.'}
                  </span>
                </div>
                {(flaggedN > 0 || L.flagOnly) && (
                  <Switch label={'Chỉ câu có cờ (' + flaggedN + ')'} on={L.flagOnly} onChange={() => start(L.dir, !L.flagOnly)} />
                )}
                <div className="set-row col">
                  <span className="set-lbl">Đúng thì tự chuyển câu</span>
                  <span className="seg">
                    {AUTONEXT_CHOICES.map((ms) => (
                      <button key={ms} type="button" aria-pressed={autoNext === ms}
                        onClick={() => { setAutoNext(ms); writeAutoNext(ms); }}>{ms ? ms / 1000 + 's' : 'Tắt'}</button>
                    ))}
                  </span>
                  <span className="set-hint">Trả lời sai luôn dừng lại để xem đáp án.</span>
                </div>
              </div>
            )}
          </span>
          <button className="icon-btn reveal-btn" type="button" onClick={() => start()} aria-label="Làm lại từ đầu">
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/></svg>
            <span className="reveal-text">Làm lại từ đầu</span>
          </button>
          {L.flagOnly && <span className="chip flag">⚑ Chỉ câu có cờ</span>}
        </span>
        <span className="mono muted" style={{ fontSize: 13 }}>{L.mastered.length} / {L.total} đã đúng</span>
      </div>
      <div className="bar"><i style={{ width: pct + '%' }} /></div>
    </>
  );

  if (!L.queue.length) {
    const hard = Object.entries(L.missed).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([key, n]) => ({ c: byKey(key), n })).filter((x) => x.c);
    const firstTry = L.total - Object.keys(L.missed).length;
    const wrong = wrongKeys(L);
    const allRight = L.mastered.length >= L.total && !wrong.length;
    return (
      <div className="study-split">
      {nav}
      <div className="learn">
        {head}
        <div className="qcard">
          <p className="eyebrow">{allRight ? 'Hoàn thành' : 'Đã hết câu hỏi'}</p>
          <h2 style={{ fontSize: 24 }}>
            {allRight ? `Bạn đã trả lời đúng cả ${L.total} câu` : `Đúng ${L.total - wrong.length}/${L.total} câu · sai ${wrong.length} câu`}
          </h2>
          <p style={{ margin: 0 }}>
            Đúng ngay lần đầu: <b className="mono">{firstTry}/{L.total}</b> · Thời gian: <span className="mono">{fmtTime(Date.now() - L.started)}</span>
          </p>
          {!allRight && (
            <p className="muted" style={{ margin: 0 }}>Bấm vào câu trong danh sách bên trái để xem lại đáp án đã chọn.</p>
          )}
          {hard.length > 0 && (
            <div>
              <p className="eyebrow" style={{ marginBottom: 6 }}>Câu hay nhầm</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {hard.map((x) => <li key={x.c.key}><b>{x.c.k}</b> – {answerText(x.c)} <span className="muted">(sai {x.n} lần)</span></li>)}
              </ul>
            </div>
          )}
          <div className="actions">
            {wrong.length > 0 && (
              <button className="btn primary" type="button"
                onClick={() => setL((s) => withOpts({ ...s, queue: mix.q ? shuffle(wrong) : s.order.filter((k) => wrong.includes(k)) }))}>
                Làm lại {wrong.length} câu sai
              </button>
            )}
            <button className={'btn' + (wrong.length ? '' : ' primary')} type="button" onClick={() => start()}>Học lại</button>
            <button className="btn" type="button" onClick={() => onTab('test')}>Làm bài kiểm tra</button>
          </div>
        </div>
      </div>
      </div>
    );
  }

  const c = byKey(L.queue[0]);
  if (!c) return null;
  const choice = isChoice(c);
  const prompt = choice || L.dir === 'k2a' ? c.k : c.a;
  const correctTxt = choice ? answerText(c) : L.dir === 'k2a' ? c.a : c.k;
  const isRight = (o) => (choice ? c.correct.includes(o.id) : o.id === c.key);
  const picked = (o) => (choice ? (L.answered ? (L.pick || []) : L.picks).includes(o.id) : o.id === L.pick);
  const ok = L.answered && (choice ? gradeChoice(c, L.pick) : L.pick === c.key);

  return (
    <div className="study-split">
    {nav}
    <div className="learn">
      {head}
      <div className="qcard">
        <div className="q-head">
          <span className="eyebrow">{choice ? (c.multi ? 'Câu hỏi nhiều đáp án' : 'Câu hỏi') : L.dir === 'k2a' ? 'Key' : 'Đáp án'}</span>
          <span className="q-head-r">
            <FlagBtn card={c} onFlag={onFlag} />
            <span className="mono">Còn {L.queue.length} lượt</span>
          </span>
        </div>
        <div className="prompt">{prompt}</div>
        <p className="eyebrow">
          {choice && c.multi
            ? <><b className="pick-n">Chọn {c.correct.length} đáp án</b>{!L.answered && L.picks.length > 0 ? ' · đã chọn ' + L.picks.length + '/' + c.correct.length : ''}</>
            : 'Chọn ' + (choice ? 'đáp án' : L.dir === 'k2a' ? 'đáp án' : 'Key') + ' đúng'}
          {' · phím '}<kbd>1</kbd>–<kbd>{Math.min(9, L.opts.length)}</kbd>
        </p>
        <div className="opts">
          {L.opts.map((o, i) => {
            let cls = '';
            if (L.answered) { if (isRight(o)) cls = ' right'; else if (picked(o)) cls = ' wrong'; }
            else if (picked(o)) cls = ' picked';
            return (
              <button key={o.id} className={'opt' + cls} type="button" disabled={L.answered} aria-pressed={choice && c.multi ? picked(o) : undefined} onClick={() => choose(i)}>
                <span className="k">{i + 1}</span><span className="t">{o.text}</span>
              </button>
            );
          })}
        </div>
        {!choice && L.opts.length < 4 && (
          <p className="notice" style={{ margin: 0 }}>Bộ thẻ chưa đủ 4 đáp án khác nhau nên chỉ có {L.opts.length} lựa chọn.</p>
        )}
        {L.answered && (
          <div className={'feedback ' + (ok ? 'good' : 'bad')}>
            <span>
              {ok ? 'Chính xác!' : 'Chưa đúng. Đáp án: ' + correctTxt}
            </span>
            <button ref={nextBtn} className="btn primary" type="button" onClick={advance}>
              Tiếp tục <kbd style={{ background: 'transparent', color: 'inherit', borderColor: 'currentColor' }}>Enter</kbd>
            </button>
          </div>
        )}
        {L.answered && <Extras card={c} />}
      </div>
      <div className="q-nav-btns">
        <button className="btn" type="button" disabled={!L.hist?.length} onClick={goPrev} title="Câu trước (phím ←)">
          <span aria-hidden="true">←</span> Câu trước
        </button>
        <span className="mono muted">{(L.order.indexOf(c.key) + 1) || ''}{L.order.indexOf(c.key) >= 0 ? ' / ' + L.order.length : ''}</span>
        <button className="btn" type="button" disabled={!L.answered && L.queue.length < 2} onClick={goNext}
          title={L.answered ? 'Câu sau (phím →)' : 'Bỏ qua, làm sau (phím →)'}>
          {L.answered ? 'Câu sau' : 'Bỏ qua'} <span aria-hidden="true">→</span>
        </button>
      </div>
    </div>
    </div>
  );
}

/** On / off row of the settings popover. */
function Switch({ label, hint, on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="set-row switch-row" onClick={onChange}>
      <span className="set-text"><span className="set-lbl">{label}</span>{hint && <span className="set-hint">{hint}</span>}</span>
      <span className="switch" aria-hidden="true"><i /></span>
    </button>
  );
}
