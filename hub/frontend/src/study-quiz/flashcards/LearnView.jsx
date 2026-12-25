import { useEffect, useId, useRef, useState } from 'react';
import { Switch } from './Settings.jsx';
import EditCardDialog from './EditCardDialog.jsx';
import EmptyState from './EmptyState.jsx';
import Extras from './Extras.jsx';
import { QImage } from './QImage.jsx';
import QuestionNav, { FlagBtn } from './QuestionNav.jsx';
import { answerText, buildOptions, retryIndex, fmtDuration, gradeChoice, isChoice, isTyping, readAutoNext, readShuffle, readWrongMode, shuffle, writeAutoNext, writeShuffle, writeWrongMode, AUTONEXT_CHOICES } from './utils.js';

/**
 * Quiz: Key - Answer cards get 4 generated options from other cards; CHOICE questions use their own options
 * (multi-select: tick then press Check).
 * A wrong answer, setting "Câu trả lời sai":
 *   retry: asked again later, after at least half of the questions not answered yet: at a random place from there
 *          (shuffle on) or after them all (shuffle off);
 *   skip:  not asked again; the round ends when every question has been shown once.
 * Going back (← / sidebar) to a question already answered shows the answer given there, without grading it again.
 */
/*
 * Where the round comes from when the quiz opens:
 *  - the answers: the server's progress (each question's latest answer: selected option(s), right / wrong, when),
 *    so another device or a reload carries on with the questions already done;
 *  - the rest (order of the questions left, question on screen, ← / → history): this browser's localStorage, per set.
 * With a round kept here, server answers given after it started (e.g. on the phone) are merged in, the newer one
 * winning; a kept answer the server no longer has means progress was reset: the round is rebuilt from the server.
 * Without one, the round is rebuilt from the server: questions not answered yet first (wrong ones again after them,
 * with "Tự động hỏi lại"), the ones done kept with their answer; shuffled, ← goes back in the order they were answered.
 */
const ROUND_KEY = 'study-quiz.learn:';
function loadRound(id, cards) {
  try {
    const s = JSON.parse(localStorage.getItem(ROUND_KEY + id) || 'null');
    if (!s || s.v !== 1 || !Array.isArray(s.order) || !Array.isArray(s.queue)) return null;
    const has = new Set(cards.map((c) => c.key));
    if (!s.order.length || !s.order.every((k) => has.has(k)) || !s.queue.every((k) => has.has(k))) return null;
    const { v, ...round } = s;
    return round;
  } catch {
    return null;
  }
}
function saveRound(id, L) {
  try {
    localStorage.setItem(ROUND_KEY + id, JSON.stringify({ v: 1, ...L, hist: (L.hist || []).slice(-100), fwd: (L.fwd || []).slice(-100) }));
  } catch { /* full or blocked: the round just is not kept */ }
}

export default function LearnView({ set, commit, active, onTab, kind, onFlag, navHead, onReset, toast, editable, onSaveSet, studyCards }) {
  const [L, setL] = useState(null);
  const [editing, setEditing] = useState(false);   // the pencil: the question on screen is being edited in a dialog
  const [subBusy, setSubBusy] = useState(false);
  const [mix, setMix] = useState(() => readShuffle(kind, 'learn'));   // { q: shuffle question order, opts: shuffle answers }
  const [autoNext, setAutoNext] = useState(readAutoNext);   // ms after a right answer, 0 = off
  const [wrongMode, setWrongMode] = useState(readWrongMode); // 'retry' | 'skip'
  const [showSettings, setShowSettings] = useState(false);  // the ⚙ settings panel
  const [askRestart, setAskRestart] = useState(false);   // "Làm lại từ đầu": the save-to-history question is open
  const [navCollapsed, setNavCollapsed] = useState(false);
  const navId = useId();
  const navToggleRef = useRef(null);
  const focusNavToggle = useRef(false);
  useEffect(() => {
    if (!focusNavToggle.current) return;
    focusNavToggle.current = false;
    navToggleRef.current?.focus({ preventScroll: true });
  }, [navCollapsed]);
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
  const restored = useRef(undefined);   // the round rebuilt when the quiz opens (null = start a new one)
  const byKey = (key) => set.cards.find((c) => c.key === key);

  const withOpts = (state, m = mix) => {
    const head = state.queue.length ? byKey(state.queue[0]) : null;
    let opts = [];
    if (head) opts = isChoice(head) ? (m.opts ? shuffle(head.options) : [...head.options]) : buildOptions(head, state.dir === 'k2a' ? 'a' : 'k', set.cards);
    return { ...state, answered: false, review: false, pick: null, picks: [], opts };
  };
  // flagOnly: study only the flagged questions (no longer offered in the settings; old saved rounds restart in full)
  const start = (dir, flagOnly = false, m = mix) => {
    const order = set.cards.filter((c) => !flagOnly || c.flagged).map((c) => c.key);
    const ids = m.q ? shuffle(order) : order;
    setL(withOpts({ dir: dir || (L && L.dir) || 'k2a', order, flagOnly: !!flagOnly, queue: ids, total: ids.length,
      mastered: [], missed: {}, answers: {}, started: Date.now() }, m));
  };

  /**
   * Put a wrong question back in the queue, after at least half of the questions not answered yet (see retryIndex):
   * random place from there when shuffling, else at the end.
   */
  const queueRetry = (queue, key, shuffled = mix.q, answers = L?.answers) => {
    if (queue.slice(1).includes(key)) return queue;
    const at = retryIndex(queue, (k) => !!answers?.[k], shuffled);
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
    for (const k of wrongKeys(s)) if (!(k === head && !s.answered)) queue = queueRetry(queue, k, mix.q, s.answers);
    return { ...s, queue };
  };

  // Start when the tab is first opened (so the timer counts from when studying really starts)
  // Key - Answer cards borrow wrong options from each other (need 2+); multiple-choice questions have their own
  const canStart = set.cards.length >= 2 || (set.cards.length === 1 && isChoice(set.cards[0]));
  useEffect(() => {
    if (!active || L || !canStart) return;
    if (restored.current === undefined) restored.current = restoreRound();   // once per mount
    if (restored.current) setL(restored.current); else start();
  });

  /** A question's latest answer as the server has it (Key - Answer cards: right / wrong only, no option kept). */
  const serverAns = (c, dir = 'k2a') => ({
    pick: isChoice(c) ? (c.selected || []) : null, lastOk: !!c.known, at: Date.parse(c.answeredAt) || 0,
    opts: isChoice(c) ? (mix.opts ? shuffle(c.options) : [...c.options]) : buildOptions(c, dir === 'k2a' ? 'a' : 'k', set.cards),
  });
  const restoreRound = () => {
    const saved = loadRound(set.id, set.cards);
    // A multiple-choice answer kept here but gone from the server: progress was reset (here or on another device)
    const reset = saved && Object.keys(saved.answers || {}).some((k) => { const c = byKey(k); return c && isChoice(c) && !c.answered; });
    if (saved && !reset) return mergeServer(saved);
    return fromServerRound();
  };
  /** Kept round + answers given elsewhere since it started (newer than the one kept here). */
  const mergeServer = (s) => {
    const inRound = new Set(s.order);
    const keepHead = !!s.answered;   // an answered head leaves the queue by itself
    let r = { ...s, answers: { ...(s.answers || {}) }, mastered: [...(s.mastered || [])], missed: { ...(s.missed || {}) }, queue: [...s.queue] };
    for (const c of set.cards) {
      if (!c.answered || !inRound.has(c.key)) continue;
      const a = serverAns(c, s.dir);
      if (a.at < (s.started || 0) || (r.answers[c.key]?.at || 0) >= a.at) continue;
      r.answers[c.key] = a;
      if (a.lastOk) { if (!r.mastered.includes(c.key)) r.mastered.push(c.key); }
      else r.missed[c.key] = (r.missed[c.key] || 0) + 1;
      r.queue = r.queue.filter((k, i) => k !== c.key || (i === 0 && keepHead));
      if (!a.lastOk && wrongMode === 'retry') r.queue = queueRetry(r.queue, c.key, mix.q, r.answers);
    }
    if (!keepHead && r.queue[0] !== s.queue[0]) r = withOpts(r);
    return r;
  };
  /** No round kept here: rebuild it from the server's answers (null = nothing answered yet: a new round). */
  const fromServerRound = () => {
    const order = set.cards.map((c) => c.key);
    const done = set.cards.filter((c) => c.answered);
    if (!done.length) return null;
    const answers = {};
    const mastered = [];
    const missed = {};
    for (const c of done) {
      answers[c.key] = serverAns(c);
      if (c.known) mastered.push(c.key); else missed[c.key] = 1;
    }
    const todo = order.filter((k) => !answers[k]);
    const again = wrongMode === 'retry' ? order.filter((k) => answers[k] && !answers[k].lastOk) : [];
    const queue = mix.q ? shuffle([...todo, ...again]) : [...todo, ...again];
    // Shuffled: ← goes back through the questions done, in the order they were answered
    const hist = [...done].sort((a, b) => answers[a.key].at - answers[b.key].at).slice(-500)
      .map((c) => ({ key: c.key, ans: answers[c.key] }));
    return withOpts({ dir: 'k2a', order, flagOnly: false, queue, total: order.length, mastered, missed, answers,
      hist, fwd: [], started: Date.now() });
  };
  // Keep the round in this browser so a page reload goes on where it was
  useEffect(() => { if (L) saveRound(set.id, L); }, [L, set.id]);

  const finish = (c, ok, picked) => {
    const next = { ...L, answered: true, lastOk: ok, pick: picked, missed: { ...L.missed }, queue: L.queue.slice(),
      answers: { ...L.answers } };
    if (ok) {
      if (!next.mastered.includes(c.key)) next.mastered = [...next.mastered, c.key];
    } else {
      next.missed[c.key] = (next.missed[c.key] || 0) + 1;
      if (wrongMode === 'retry') next.queue = queueRetry(next.queue, c.key, mix.q, next.answers);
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
    // Same time as the answer sent to the server (set by commit), so merging it back later sees it is the same one
    next.answers[c.key] = { pick: picked, lastOk: ok, opts: L.opts, at: Date.parse(c.answeredAt) || Date.now() };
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
  /**
   * Show question `key` now. Already answered: shown with the answer given (nothing graded again; a pending retry
   * stays queued). Not answered yet: asked now. The question on screen stays in the round if it is not answered.
   */
  const showAt = (s, key, extra) => {
    const rest = s.answered ? s.queue.slice(1) : s.queue;
    const ans = s.answers?.[key];
    if (ans) return { ...s, ...extra, queue: [key, ...rest], answered: true, review: true, picks: [], ...ans };
    return withOpts({ ...s, ...extra, queue: [key, ...rest.filter((k) => k !== key)] });
  };
  // Position of the question on screen in the set's order (-1 on the end screen)
  const posOf = (s) => (s.queue.length ? s.order.indexOf(s.queue[0]) : -1);
  /**
   * Go on from an answered question.
   * In order (no shuffle): while looking back at answered questions, → goes to the next question of the set.
   * Shuffled: after ←, first walk forward again through the questions left that way (fwd, newest last).
   * Then on with the queue.
   */
  const stepOn = (s) => {
    const hist = pushHist(s);
    if (!mix.q && s.review) {
      const key = s.order[posOf(s) + 1];
      if (key) return showAt(s, key, { hist, fwd: [] });
    }
    if (mix.q && s.review && s.fwd?.length) {
      const fwd = s.fwd.slice();
      const e = fwd.pop();
      return { ...s, hist, fwd, queue: [e.key, ...s.queue.slice(1)], answered: true, review: true, picks: [], ...e.ans };
    }
    return withOpts({ ...s, hist, fwd: [], queue: s.queue.slice(1) });
  };
  const advance = () => setL((s) => (s.queue.length ? stepOn(s) : s));
  /** → / "Câu sau": answered = go on (Enter too); not answered = skip it for now (it comes back at the end). */
  /**
   * Answer the question on screen again: shown unanswered (options shuffled again if that is on). The answer given
   * stays until the new one replaces it; a retry of it waiting later in the queue is dropped (it is asked now).
   */
  const redo = () => setL((s) => {
    if (!s.queue.length || !s.answered) return s;
    const key = s.queue[0];
    return withOpts({ ...s, queue: [key, ...s.queue.slice(1).filter((k) => k !== key)] });
  });
  const goNext = () => setL((s) => {
    if (!s.queue.length) return s;
    if (s.answered) return stepOn(s);
    if (s.queue.length < 2) return s;
    return withOpts({ ...s, hist: pushHist(s), queue: [...s.queue.slice(1), s.queue[0]] });
  });
  /**
   * ←: in order (no shuffle): the question just before in the set (from the end screen: the last one).
   * Shuffled: the question shown before, in the order they were shown.
   * Answered: shown again as answered (your pick + the right answer); not answered: asked now.
   */
  const canPrev = (s) => (mix.q ? !!s.hist?.length : s.order.length > 0 && posOf(s) !== 0);
  const goPrev = () => setL((s) => {
    if (!mix.q) {
      const i = posOf(s);
      const key = i < 0 ? s.order[s.order.length - 1] : s.order[i - 1];
      return key ? showAt(s, key, { hist: pushHist(s), fwd: [] }) : s;
    }
    const hist = [...(s.hist || [])];
    const entry = hist.pop();
    if (!entry) return s;
    const rest = s.answered ? s.queue.slice(1) : s.queue;
    // The answered question on screen leaves the queue: remember it so → comes back to it (an unanswered one stays queued)
    const fwd = s.answered && s.queue.length
      ? [...(s.fwd || []), { key: s.queue[0], ans: { pick: s.pick, lastOk: s.lastOk, opts: s.opts } }]
      : s.fwd || [];
    if (entry.ans) return { ...s, hist, fwd, queue: [entry.key, ...rest], answered: true, review: true, picks: [], ...entry.ans };
    return withOpts({ ...s, hist, fwd, queue: [entry.key, ...rest.filter((k) => k !== entry.key)] });
  });
  // Shuffle on / off mid-round: only the questions still to do change order; the answers given stay.
  // Turning shuffle on while the question on screen is not answered (nothing ticked yet) moves on to a random
  // question right away (never the same one); an answered question, or one with options ticked, stays on screen.
  const reorder = (state, shuffled) => {
    const untouched = state.queue.length > 1 && !state.answered && !state.review && !(state.picks?.length);
    if (shuffled && untouched) {
      const q = shuffle(state.queue);
      if (q[0] === state.queue[0]) { const j = 1 + Math.floor(Math.random() * (q.length - 1)); [q[0], q[j]] = [q[j], q[0]]; }
      return withOpts({ ...state, queue: q });
    }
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
  // Sidebar: go to a question now (answered: shown with the answer given; not answered: asked now)
  const jump = (key) => setL((s) => (s.queue[0] === key ? s : showAt(s, key, { hist: pushHist(s), fwd: [] })));

  useEffect(() => { if (L && L.answered) nextBtn.current?.focus({ preventScroll: true }); }, [L]);

  // Right answer + auto-next on: go on by itself (a wrong answer always waits, so the correction can be read)
  useEffect(() => {
    if (!active || askRestart || !L?.answered || !L.lastOk || L.review || !autoNext) return undefined;
    const t = setTimeout(advance, autoNext);
    return () => clearTimeout(t);
  }, [active, askRestart, L, autoNext]);

  // Keys A–E or 1–9 pick an option, Enter checks / goes to the next question
  useEffect(() => {
    if (!active || !L || askRestart) return undefined;
    const onKey = (e) => {
      if (editing || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (/^[1-9]$/.test(e.key)) choose(+e.key - 1);
      else if (/^[a-e]$/i.test(e.key)) choose(e.key.toLowerCase().charCodeAt(0) - 97);
      else if ((e.key === 'f' || e.key === 'F') && onFlag && L.queue.length) { const c = byKey(L.queue[0]); if (c) onFlag(c); }
      else if ((e.key === 'r' || e.key === 'R') && L.answered) redo();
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

  /**
   * After editing the question on screen: its options are re-read from the card (same order as shown, new ones at the
   * end, removed ones gone), also in the answer kept for ← / the sidebar. Key - Answer cards not answered yet get new
   * options (their texts come from the cards).
   */
  const afterEdit = (key) => setL((s) => {
    const head = byKey(key);
    if (!head) return s;
    if (!isChoice(head)) return s.queue[0] === key && !s.answered ? withOpts(s) : s;
    const fresh = (opts) => {
      const byId = new Map(head.options.map((o) => [o.id, o]));
      const kept = (opts || []).map((o) => byId.get(o.id)).filter(Boolean);
      return [...kept, ...head.options.filter((o) => !kept.includes(o))];
    };
    const answers = s.answers?.[key] ? { ...s.answers, [key]: { ...s.answers[key], opts: fresh(s.answers[key].opts) } } : s.answers;
    return { ...s, answers, opts: s.queue[0] === key ? fresh(s.opts) : s.opts };
  });
  const saveEdit = (card) => {
    setEditing(false);
    commit();
    afterEdit(card.key);
    onSaveSet?.();
    toast?.('Đã sửa câu ' + (set.cards.indexOf(card) + 1));
  };

  if (!set.cards.length) return <EmptyState message="Bộ thẻ đang trống" onTab={onTab} />;
  if (!canStart) return <EmptyState message="Cần ít nhất 2 thẻ để làm trắc nghiệm" onTab={onTab} />;
  if (!L) return null;

  const restart = () => {
    if (Object.keys(L.answers || {}).length || (onReset && set.cards.some((c) => c.answered))) {
      setShowSettings(false);
      setAskRestart(true);
    } else {
      start();
    }
  };
  const answeredCards = askRestart && onReset ? set.cards.filter((c) => c.answered) : null;
  // An answered question may still be on screen while a retry of it is queued.
  const remaining = new Set(L.answered ? L.queue.slice(1) : L.queue).size;
  const navLabel = navCollapsed ? 'Hiện danh sách câu hỏi' : 'Ẩn danh sách câu hỏi';
  const splitClass = 'study-split' + (navCollapsed ? ' nav-collapsed' : '');
  const navToggle = (
    <button ref={navToggleRef} className={navCollapsed ? 'icon-btn' : 'icon-btn qnav-action'} type="button"
      aria-label={navLabel} title={navLabel} aria-expanded={!navCollapsed} aria-controls={navId}
      onClick={() => { focusNavToggle.current = true; setNavCollapsed((value) => !value); }}>
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor"
        strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M9 4v16" />
        <path d={navCollapsed ? 'm13 9 3 3-3 3' : 'm16 9-3 3 3 3'} />
      </svg>
    </button>
  );

  const nav = (
    <QuestionNav
      id={navId}
      hidden={navCollapsed}
      topAction={!navCollapsed && navToggle}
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
                <Switch label="Xáo câu hỏi" hint="Đổi thứ tự các câu chưa làm, chuyển ngay sang một câu ngẫu nhiên" on={mix.q}
                  onChange={() => { const m = { ...mix, q: !mix.q }; setMix(m); writeShuffle(kind, m, 'learn'); setL((x) => reorder(x, m.q)); }} />
                <Switch label="Xáo đáp án" on={mix.opts}
                  onChange={() => { const m = { ...mix, opts: !mix.opts }; setMix(m); writeShuffle(kind, m, 'learn'); setL((x) => (x.answered ? x : withOpts(x, m))); }} />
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
          {/* Nothing answered yet: restart right away; otherwise ask whether to keep this round in history */}
          <button className="icon-btn reveal-btn" type="button" aria-label="Làm lại từ đầu"
            onClick={restart}>
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5"/></svg>
            <span className="reveal-text">Làm lại từ đầu</span>
          </button>
          {navCollapsed && navToggle}
          {askRestart && (
            <RestartDialog
              done={answeredCards?.length ?? Object.keys(L.answers || {}).length}
              wrong={answeredCards?.filter((c) => !c.known).length ?? wrongKeys(L).length}
              total={onReset ? set.cards.length : L.total} server={!!onReset}
              onClose={() => setAskRestart(false)}
              onChoose={async (save) => {
                try {
                  // Server progress reset (with or without a history entry): the parent starts the quiz again
                  if (onReset) await onReset(save); else start();
                  setAskRestart(false);
                } catch (e) {
                  toast?.(e.message);
                }
              }}
            />
          )}
        </span>
        <span className="learn-remaining">Còn {remaining} câu</span>
      </div>
    </>
  );

  if (!L.queue.length) {
    const hard = Object.entries(L.missed).sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([key, n]) => ({ c: byKey(key), n })).filter((x) => x.c);
    const firstTry = L.total - Object.keys(L.missed).length;
    const wrong = wrongKeys(L);
    const allRight = L.mastered.length >= L.total && !wrong.length;
    // Every question answered wrong at least once this round (most missed first): for "Tạo bộ con"
    const missedKeys = Object.entries(L.missed).sort((a, b) => b[1] - a[1]).map(([k]) => k).filter((k) => byKey(k));
    const makeSubset = async () => {
      setSubBusy(true);
      try { await studyCards(missedKeys, 'Câu hay sai · Làm bài'); } catch (e) { toast?.(e.message); } finally { setSubBusy(false); }
    };
    return (
      <div className={splitClass}>
      {nav}
      <div className="learn">
        {head}
        <div className="qcard">
          <p className="eyebrow">{allRight ? 'Hoàn thành' : 'Đã hết câu hỏi'}</p>
          <h2 style={{ fontSize: 24 }}>
            {allRight ? `Bạn đã trả lời đúng cả ${L.total} câu` : `Đúng ${L.total - wrong.length}/${L.total} câu · sai ${wrong.length} câu`}
          </h2>
          <p style={{ margin: 0 }}>
            Đúng ngay lần đầu: <b className="mono">{firstTry}/{L.total}</b> · Thời gian: <b>{fmtDuration(Date.now() - L.started)}</b>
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
            <button className={'btn' + (wrong.length ? '' : ' primary')} type="button" onClick={restart}>Học lại</button>
            <button className="btn" type="button" onClick={() => onTab('test')}>Làm bài kiểm tra</button>
            {studyCards && missedKeys.length > 0 && (
              <button className="btn" type="button" disabled={subBusy}
                title="Tạo bộ con gồm mọi câu đã trả lời sai ít nhất một lần trong lượt này, rồi mở bộ con đó"
                onClick={makeSubset}>
                {subBusy ? 'Đang tạo…' : `Tạo bộ con ${missedKeys.length} câu hay sai`}
              </button>
            )}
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
    <div className={splitClass}>
    {nav}
    <div className="learn">
      {head}
      {editing && (
        <EditCardDialog card={c} index={set.cards.indexOf(c)} onClose={() => setEditing(false)} onSave={() => saveEdit(c)} />
      )}
      <div className="qcard">
        <div className="q-head">
          <span className="eyebrow">{choice ? (c.multi ? 'Câu hỏi nhiều đáp án' : 'Câu hỏi') : L.dir === 'k2a' ? 'Key' : 'Đáp án'}</span>
          <span className="q-head-r">
            {editable && (
              <button className="icon-btn" type="button" onClick={() => setEditing(true)} aria-label={'Sửa câu ' + (set.cards.indexOf(c) + 1)} title="Sửa câu này">
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></svg>
              </button>
            )}
            <CopyQuestionBtn prompt={prompt} opts={L.opts} index={set.cards.indexOf(c) + 1} toast={toast} />
            <button className="icon-btn" type="button" onClick={redo} disabled={!L.answered}
              aria-label={'Làm lại câu ' + (set.cards.indexOf(c) + 1)}
              title={L.answered ? 'Làm lại câu này (phím R)' : 'Trả lời xong thì bấm để làm lại câu này'}>
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12a8 8 0 1 0 2.4-5.7" /><path d="M4 4v4.5h4.5" /></svg>
            </button>
            <FlagBtn card={c} onFlag={onFlag} />
            {L.order.includes(c.key) && <span className="mono">Câu {L.order.indexOf(c.key) + 1}</span>}
          </span>
        </div>
        {(choice || L.dir === 'k2a') && <QImage value={c.img} />}
        {prompt && <div className="prompt">{prompt}</div>}
        <p className="eyebrow">
          {choice && c.multi
            ? <><b className="pick-n">Chọn {c.correct.length} đáp án</b>{!L.answered && L.picks.length > 0 ? ' · đã chọn ' + L.picks.length + '/' + c.correct.length : ''}</>
            : 'Chọn ' + (choice ? 'đáp án' : L.dir === 'k2a' ? 'đáp án' : 'Key') + ' đúng'}
          {' · phím '}<kbd>A</kbd>–<kbd>{String.fromCharCode(64 + Math.min(5, L.opts.length))}</kbd>
        </p>
        <div className="opts">
          {L.opts.map((o, i) => {
            let cls = '';
            if (L.answered) { if (isRight(o)) cls = ' right'; else if (picked(o)) cls = ' wrong'; }
            else if (picked(o)) cls = ' picked';
            return (
              <button key={o.id} className={'opt' + cls} type="button" disabled={L.answered} aria-pressed={choice && c.multi ? picked(o) : undefined} onClick={() => choose(i)}>
                <span className="k">{i < 26 ? String.fromCharCode(65 + i) : i + 1}</span><span className="t">{o.text}</span>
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
          </div>
        )}
        {L.answered && <Extras card={c} />}
      </div>
      <div className="q-nav-btns">
        <button className="btn" type="button" disabled={!canPrev(L)} onClick={goPrev} title="Câu trước (phím ←)">
          <span aria-hidden="true">←</span> Câu trước
        </button>
        <span className="mono muted">{(L.order.indexOf(c.key) + 1) || ''}{L.order.indexOf(c.key) >= 0 ? ' / ' + L.order.length : ''}</span>
        {/* Answered: the way on (focused, so Enter goes on too); not answered: skip it for now */}
        <button ref={nextBtn} className={'btn' + (L.answered ? ' primary' : '')} type="button" disabled={!L.answered && L.queue.length < 2}
          onClick={goNext} title={L.answered ? 'Câu sau (phím → hoặc Enter)' : 'Bỏ qua, làm sau (phím →)'}>
          {L.answered ? 'Câu sau' : 'Bỏ qua'} <span aria-hidden="true">→</span>
        </button>
      </div>
    </div>
    </div>
  );
}

/**
 * "Làm lại từ đầu" with answers given: keep this round in history first, or just start again?
 * server = false (a whole folder studied at once): only this screen starts again, each set's progress stays.
 */
function RestartDialog({ done, wrong, total, server, onClose, onChoose }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(null);   // the choice being sent
  useEffect(() => { ref.current?.showModal(); }, []);
  const pick = async (save) => { setBusy(save ? 'save' : 'drop'); await onChoose(save); setBusy(null); };
  return (
    <dialog ref={ref} className="confirm" aria-labelledby="restartTitle" onCancel={(e) => { e.preventDefault(); if (!busy) onClose(); }}>
      <h3 id="restartTitle">Làm lại từ đầu?</h3>
      {server ? (
        <p>
          Bạn đã làm <b className="mono">{done}/{total}</b> câu (sai <b className="mono">{wrong}</b>).
          Lưu kết quả lượt này vào Lịch sử trước khi đặt lại tiến độ không?
        </p>
      ) : (
        <p>Bắt đầu lại lượt làm bài trên màn hình này. Tiến độ đã lưu của từng bộ vẫn giữ nguyên.</p>
      )}
      <div className="actions">
        <button className="btn" type="button" autoFocus disabled={!!busy} onClick={onClose}>Huỷ</button>
        {server ? (
          <>
            <button className="btn danger" type="button" disabled={!!busy} onClick={() => pick(false)}>
              {busy === 'drop' ? 'Đang đặt lại…' : 'Không lưu'}
            </button>
            <button className="btn primary" type="button" disabled={!!busy} onClick={() => pick(true)}>
              {busy === 'save' ? 'Đang lưu…' : 'Lưu vào lịch sử'}
            </button>
          </>
        ) : (
          <button className="btn primary" type="button" onClick={() => pick(false)}>Làm lại</button>
        )}
      </div>
    </dialog>
  );
}

/**
 * Copies the question and its options as shown (A. … B. …), e.g. to ask someone or an AI about it.
 * Never the answer, the explanation or the theory.
 */
function CopyQuestionBtn({ prompt, opts, index, toast }) {
  const [done, setDone] = useState(false);
  useEffect(() => { setDone(false); }, [prompt]);
  const copy = async () => {
    const lines = opts.map((o, i) => (i < 26 ? String.fromCharCode(65 + i) : i + 1) + '. ' + o.text);
    const text = [String(prompt || '').trim(), '', ...lines].join('\n').trim();
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      toast?.('Đã sao chép câu ' + index + ' (không kèm đáp án)');
    } catch {
      toast?.('Trình duyệt không cho sao chép. Hãy bôi đen rồi nhấn Ctrl+C.');
    }
  };
  return (
    <button className="icon-btn" type="button" onClick={copy} aria-label={'Sao chép câu ' + index + ' và các lựa chọn'}
      title="Sao chép câu hỏi và các lựa chọn (không kèm đáp án)">
      {done ? (
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
      ) : (
        <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2" /><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3" /></svg>
      )}
    </button>
  );
}
