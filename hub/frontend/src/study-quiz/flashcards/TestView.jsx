import { useCallback, useEffect, useRef, useState } from 'react';
import EmptyState from './EmptyState.jsx';
import Extras from './Extras.jsx';
import { QImage } from './QImage.jsx';
import QuestionNav, { FlagBtn } from './QuestionNav.jsx';
import { answerText, buildOptions, fmtTime, gradeChoice, gradeWritten, isChoice, isFlash, isTyping, norm, readShuffle, shuffle, writeShuffle } from './utils.js';

const TYPE_LABEL = { mc: 'Trắc nghiệm', tf: 'Đúng / Sai', written: 'Tự luận', choice: 'Câu trắc nghiệm', flash: 'Thẻ ghi nhớ' };

/**
 * Red button that only acts on the 2nd click (within 3 s): the 1st click asks again (armedText), so a stray click
 * does not throw anything away (the test being done, history...).
 */
export function ConfirmTwiceBtn({ onConfirm, children, armedText = 'Bấm lần nữa để tạo lại', disabled }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return undefined;
    const t = setTimeout(() => setArmed(false), 3000);
    return () => clearTimeout(t);
  }, [armed]);
  return (
    <button className={'btn danger solid sm' + (armed ? ' armed' : '')} type="button" aria-live="polite" disabled={disabled}
      onClick={() => { if (armed) { setArmed(false); onConfirm(); } else setArmed(true); }} onBlur={() => setArmed(false)}>
      {armed ? armedText : children}
    </button>
  );
}

/*
 * A test ("Kiểm tra") is kept apart from the study progress: it never changes "Đã thuộc".
 * With a server (api): the test is created there when it starts (questions in the test's order), saved while being
 * done and graded there when handed in (then it is in "Lịch sử"). The options of a question are not saved: they are
 * shuffled again when the test is opened again, the answer is kept by id.
 *   - this browser: the whole test in localStorage every 7 s and on leaving the tab (survives a crash / no network)
 *   - server: changed answers every 7 s, the time spent every 30 s while the test is on screen, and right away
 *     (keepalive) when the tab is hidden or closed
 * Time spent: counted while the "Kiểm tra" tab is on screen in a shown browser tab.
 * Without a server (a whole group studied at once): only this browser's localStorage.
 */
const LS_TEST = 'study-quiz.test:';
const LOCAL_EVERY = 7_000;
const BEAT_EVERY = 30_000;
const readLocal = (id) => { try { return JSON.parse(localStorage.getItem(LS_TEST + id) || 'null'); } catch { return null; } };
const writeLocal = (id, v) => {
  try { if (v) localStorage.setItem(LS_TEST + id, JSON.stringify(v)); else localStorage.removeItem(LS_TEST + id); } catch { /* full / private mode */ }
};

/** Answer as the server keeps it (null = blank). mc: the picked card's id (its key). */
const toWire = (q) => {
  if (q.type === 'flash') return true;   // a study round's flashcard (Lịch sử): known / not yet
  if (q.type === 'choice') return q.user.length ? q.user : null;
  if (q.type === 'mc' || q.type === 'tf') return q.user ?? null;
  const s = String(q.user ?? '').trim();
  return s || null;
};

/** One question of the test from its saved form (it: { questionId, type, dir, truth }) and the answer kept. */
export function makeQ(c, it, pos, cards, mixOpts, user, at) {
  if (it.type === 'choice') {
    const ids = Array.isArray(user) ? user.filter((id) => c.options.some((o) => o.id === id)) : [];
    return { pos, at, card: c, type: 'choice', dir: 'k2a', prompt: c.k, answer: answerText(c), opts: mixOpts ? shuffle(c.options) : [...c.options], user: ids, ok: null };
  }
  const flashPool = cards.filter(isFlash);
  const pf = it.dir === 'k2a' ? 'k' : 'a';
  const af = it.dir === 'k2a' ? 'a' : 'k';
  const q = { pos, at, card: c, type: it.type, dir: it.dir, prompt: c[pf], answer: c[af], user: null, ok: null };
  if (it.type === 'mc') {
    q.opts = buildOptions(c, af, cards);
    // The card picked before must be among the (newly drawn) options
    const was = user != null && cards.find((x) => x.key === user);
    if (was && !q.opts.some((o) => o.id === was.key)) {
      const i = q.opts.findIndex((o) => o.id !== c.key);
      if (i >= 0) q.opts[i] = { id: was.key, text: was[af] };
    }
    if (was) q.user = was.key;
  } else if (it.type === 'tf') {
    const others = flashPool.filter((x) => x.key !== c.key && norm(x[af]) !== norm(c[af]) && norm(x[pf]) !== norm(c[pf]));
    q.truth = it.truth !== false || !others.length;
    q.shown = q.truth ? c[af] : others[Math.floor(Math.random() * others.length)][af];
    if (typeof user === 'boolean') q.user = user;
  } else if (typeof user === 'string') q.user = user;
  return q;
}

/** Test state (T) from its saved form: { id, settings, items, answers: { pos: { a, at } }, cur, durationMs }. */
function restoreDoc(doc, cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const mixOpts = doc.settings?.shuffleOpts !== false;
  const qs = [];
  doc.items.forEach((it, pos) => {
    const c = byId.get(it.questionId);
    if (!c || isChoice(c) !== (it.type === 'choice')) return;   // deleted / changed since: left out
    const saved = doc.answers?.[pos];
    qs.push(makeQ(c, it, pos, cards, mixOpts, saved?.a ?? null, saved?.at || null));
  });
  if (!qs.length) return null;
  return {
    // cur: position in the test (questions left out shift the index on screen)
    id: doc.id || null, items: doc.items, settings: doc.settings || {}, qs, cur: Math.max(0, qs.findIndex((q) => q.pos >= (doc.cur || 0))),
    submitted: false, types: doc.settings?.types || [], dir: doc.settings?.dir || 'mix', confirm: false, durationMs: doc.durationMs || 0,
  };
}

/** The server's test in the saved form (merged with this browser's copy of it: the newer answer wins). */
function docFromServer(d, local) {
  const answers = {};
  d.answers.forEach((a) => { if (a.answer != null) answers[a.position] = { a: a.answer, at: a.answeredAt }; });
  const dirty = [];
  let cur = d.test.currentIndex;
  let durationMs = d.test.durationMs;
  if (local?.id === d.test.id) {
    Object.entries(local.answers || {}).forEach(([pos, x]) => {
      const s = answers[pos];
      if (!s || (x.at && (!s.at || x.at > s.at))) { answers[pos] = x; dirty.push(+pos); }
    });
    cur = local.cur ?? cur;
    durationMs = Math.max(durationMs, local.durationMs || 0);
  }
  return {
    doc: { id: d.test.id, settings: d.test.settings || {}, items: d.answers.map((a) => ({ questionId: a.questionId, type: a.type, dir: a.dir, truth: a.truth })), answers, cur, durationMs },
    dirty,
  };
}

/** Time spent on screen, ticking by itself (the rest of the test is not redrawn every second). */
function Elapsed({ get }) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(t); }, []);
  return <span className="mono">{fmtTime(get())}</span>;
}

export default function TestView({ set, onTab, studyCards, kind, onFlag, navHead, navTitle, active, api, toast, request }) {
  const [TS, setTS] = useState({ count: null, types: { mc: true, tf: true, written: true }, dir: 'mix' });
  const [T, setT] = useState(null);
  const [loading, setLoading] = useState(!!api);
  const [busy, setBusy] = useState(false);
  const resultRef = useRef(null);
  const TRef = useRef(T);
  TRef.current = T;
  const dirty = useRef(new Set());       // positions answered since the last send
  const lastSent = useRef(0);
  const sending = useRef(false);
  const clock = useRef({ base: 0, since: null });
  const elapsed = useCallback(() => clock.current.base + (clock.current.since ? Date.now() - clock.current.since : 0), []);
  const doing = !!T && !T.submitted;

  /** The test as kept in this browser. */
  const saveLocal = useCallback(() => {
    const t = TRef.current;
    if (!t || t.submitted) return;
    const answers = {};
    t.qs.forEach((q) => { const a = toWire(q); if (a != null) answers[q.pos] = { a, at: q.at }; });
    writeLocal(set.id, { v: 1, id: t.id, settings: t.settings, items: t.items, answers, cur: t.qs[t.cur]?.pos ?? 0, durationMs: elapsed() });
  }, [set.id, elapsed]);

  /** Sends what changed (and the time spent). keepalive: the tab is being hidden / closed. */
  const send = useCallback(async (keepalive = false) => {
    const t = TRef.current;
    if (!api || !t?.id || t.submitted || (sending.current && !keepalive)) return;
    const pos = [...dirty.current];
    dirty.current.clear();
    const body = {
      currentIndex: t.qs[t.cur]?.pos ?? 0, durationMs: elapsed(),
      answers: pos.map((p) => { const q = t.qs.find((x) => x.pos === p); return { position: p, answer: toWire(q), answeredAt: q.at }; }),
    };
    sending.current = true;
    lastSent.current = Date.now();
    try {
      await api.testSave(set.id, t.id, body, keepalive);
    } catch (e) {
      if (e.status === 404 || e.status === 409) {   // handed in / cancelled on another device
        if (TRef.current?.id === t.id) { writeLocal(set.id, null); setT(null); toast?.('Bài kiểm tra này đã được nộp hoặc huỷ ở nơi khác.'); }
      } else pos.forEach((p) => dirty.current.add(p));   // offline: sent again later
    } finally {
      sending.current = false;
    }
  }, [api, set.id, elapsed, toast]);

  // Opening the set: go on with the test in progress (server, merged with this browser's copy; offline: the copy)
  const restored = useRef(false);
  useEffect(() => {
    if (restored.current || !set.cards.length) return;
    restored.current = true;
    const local = readLocal(set.id);
    const go = (doc, dirtyPos = []) => {
      const t = doc && restoreDoc(doc, set.cards);
      if (!t) return;
      clock.current = { base: t.durationMs, since: null };
      dirtyPos.forEach((p) => dirty.current.add(p));
      setT(t);
    };
    if (!api) { go(local); return; }
    api.testCurrent(set.id)
      .then((d) => {
        if (!d) { writeLocal(set.id, null); return; }   // none on the server (handed in / cancelled elsewhere)
        const { doc, dirty: newer } = docFromServer(d, local);
        go(doc, newer);
      })
      .catch(() => { if (local?.id) go(local, Object.keys(local.answers || {}).map(Number)); })
      .finally(() => setLoading(false));
  }, [api, set.id, set.cards]);

  // Time runs while the test is on screen in a shown browser tab
  useEffect(() => {
    const c = clock.current;
    const run = () => { if (!c.since) c.since = Date.now(); };
    const stop = () => { if (c.since) { c.base += Date.now() - c.since; c.since = null; } };
    if (!doing || !active) { stop(); return undefined; }
    if (!document.hidden) run();
    const onVis = () => {
      if (document.hidden) { stop(); saveLocal(); send(true); } else run();
    };
    const onLeave = () => { stop(); saveLocal(); send(true); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', onLeave);
      stop();
    };
  }, [doing, active, saveLocal, send]);

  // Every 7 s: this browser's copy; the server gets new answers, or the time spent every 30 s
  useEffect(() => {
    if (!doing) return undefined;
    const t = setInterval(() => {
      saveLocal();
      if (dirty.current.size || (clock.current.since && Date.now() - lastSent.current >= BEAT_EVERY)) send();
    }, LOCAL_EVERY);
    return () => clearInterval(t);
  }, [doing, saveLocal, send]);

  // While doing the test: ← / → previous / next question, A–E or 1–9 pick an option of the question on screen
  useEffect(() => {
    if (!doing || !active) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e) || document.querySelector('dialog[open]')) return;
      if (e.key === 'ArrowRight') { e.preventDefault(); setT((t) => ({ ...t, cur: Math.min(t.qs.length - 1, t.cur + 1) })); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setT((t) => ({ ...t, cur: Math.max(0, t.cur - 1) })); }
      else if (/^[1-9]$/.test(e.key)) document.querySelectorAll('.test-one .opt')[+e.key - 1]?.click();
      else if (/^[a-e]$/i.test(e.key)) document.querySelectorAll('.test-one .opt')[e.key.toLowerCase().charCodeAt(0) - 97]?.click();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [doing, active]);

  // A test asked for from elsewhere ("Lịch sử": redo the wrong ones / a new test); waits until the saved test is restored
  const startRef = useRef(null);
  const handledReq = useRef(request?.n ?? 0);
  useEffect(() => {
    if (!request || loading || request.n === handledReq.current) return;
    handledReq.current = request.n;
    const t = TRef.current;
    if (t && !t.submitted) { toast?.('Đang có bài kiểm tra làm dở, hãy nộp hoặc huỷ bài đó trước'); return; }
    if (request.mode === 'retry') startRef.current?.(request.types, request.keys.length, request.dir, request.keys).catch((e) => toast?.(e.message));
    else setT(null);
  }, [request, loading, toast]);

  if (!set.cards.length) return <EmptyState message="Bộ thẻ đang trống" onTab={onTab} />;

  const flashPool = set.cards.filter(isFlash);

  /** Makes the test (order, types) and creates it on the server; throws if that fails (shown on the setup screen). */
  const startTest = async (types, count, dir, onlyKeys, flagOnly) => {
    let pool = set.cards;
    if (onlyKeys) pool = pool.filter((c) => onlyKeys.includes(c.key));
    if (flagOnly) pool = pool.filter((c) => c.flagged);
    const mix = readShuffle(kind, 'test');
    const picked = (mix.q ? shuffle(pool) : pool).slice(0, count);
    const typeSeq = shuffle(picked.map((_, i) => types[i % types.length]));
    const items = picked.map((c, i) => {
      if (isChoice(c)) return { questionId: c.id, type: 'choice', dir: null, truth: null };
      let type = typeSeq[i];
      if (type === 'mc' && flashPool.length < 2) type = 'written';
      const d = dir === 'mix' ? (Math.random() < 0.5 ? 'k2a' : 'a2k') : dir;
      return { questionId: c.id, type, dir: d, truth: type === 'tf' ? Math.random() < 0.5 : null };
    });
    const settings = { types, dir, count: picked.length, shuffleQ: !!mix.q, shuffleOpts: !!mix.opts, flagOnly: !!flagOnly, retry: !!onlyKeys };
    let id = null;
    if (api) {
      setBusy(true);
      try {
        id = (await api.testStart(set.id, settings, items)).test.id;
      } finally {
        setBusy(false);
      }
    }
    const t = restoreDoc({ id, settings, items, answers: {}, cur: 0, durationMs: 0 }, set.cards);
    dirty.current.clear();
    clock.current = { base: 0, since: null };
    lastSent.current = Date.now();
    setT(t);
    writeLocal(set.id, null);
    window.scrollTo({ top: 0 });
  };
  startRef.current = startTest;

  if (loading) return <div className="panel muted" role="status">Đang mở bài kiểm tra…</div>;
  if (!T) return <TestSetup set={set} TS={TS} setTS={setTS} onStart={startTest} kind={kind} busy={busy} />;

  const N = T.qs.length;
  const isAnswered = (q) => toWire(q) != null;
  const answered = T.qs.filter(isAnswered).length;
  const setAnswer = (i, user) => {
    const at = new Date().toISOString();
    dirty.current.add(T.qs[i].pos);
    setT((t) => ({ ...t, qs: t.qs.map((q, j) => (j === i ? { ...q, user, at } : q)) }));
  };

  /** Hands in: graded on the server (the browser's grading only for typed answers, which accepts near matches). */
  const submit = async () => {
    const durationMs = elapsed();
    let qs = T.qs.map((q) => {
      let ok, near;
      if (q.type === 'choice') ok = gradeChoice(q.card, q.user);
      else if (q.type === 'mc') ok = q.user === q.card.key;
      else if (q.type === 'tf') ok = q.user === q.truth;
      else ({ ok, near } = gradeWritten(q, set.cards));
      return { ...q, ok: !!ok, near };
    });
    if (api && T.id) {
      setBusy(true);
      try {
        const d = await api.testSubmit(set.id, T.id, {
          currentIndex: 0, durationMs,
          answers: qs.map((q) => ({ position: q.pos, answer: toWire(q), answeredAt: q.at, correct: q.type === 'written' ? q.ok : undefined })),
        });
        const byPos = new Map(d.answers.map((a) => [a.position, a.isCorrect]));
        qs = qs.map((q) => ({ ...q, ok: byPos.has(q.pos) ? !!byPos.get(q.pos) : q.ok }));
      } catch (e) {
        toast?.(e.message);
        return;
      } finally {
        setBusy(false);
      }
    }
    dirty.current.clear();
    writeLocal(set.id, null);
    setT({ ...T, qs, submitted: true, durationMs, confirm: false });
    setTimeout(() => resultRef.current?.scrollIntoView({ block: 'start' }), 0);
  };

  const cancel = () => {
    if (api && T.id) api.testDelete(set.id, T.id).catch(() => {});
    dirty.current.clear();
    writeLocal(set.id, null);
    setT(null);
  };

  const accept = (i) => {
    const q = T.qs[i];
    setT((t) => ({ ...t, qs: t.qs.map((x, j) => (j === i ? { ...x, ok: true, near: null } : x)) }));
    if (api && T.id) api.testAccept(set.id, T.id, q.pos).catch((e) => toast?.(e.message));
  };

  const askSubmit = () => (answered < N ? setT({ ...T, confirm: true }) : submit());

  /** Question i on screen (one at a time while doing the test). */
  const go = (i) => {
    setT((t) => ({ ...t, cur: Math.max(0, Math.min(t.qs.length - 1, i)), confirm: false }));
    // Scrolled down past the top of the question (long question, phone): show the new one from its top
    requestAnimationFrame(() => {
      const el = document.querySelector('.test-one');
      if (el && el.getBoundingClientRect().top < 0) el.scrollIntoView({ block: 'start' });
    });
  };
  const nav = (
    <QuestionNav
      head={(
        <>
          {navTitle ? (
            // The test's own progress: answered in this test (starts at 0 with each new test), not the set's
            <>
              {navTitle}
              <div className="mastery">
                <div className="row"><span>Đã trả lời</span><span className="mono">{answered} / {N}</span></div>
                <div className="bar answered"><i style={{ width: (N ? (answered / N) * 100 : 0) + '%' }} /></div>
              </div>
            </>
          ) : navHead}
          <div className="test-timer" title="Chỉ đếm khi tab Kiểm tra đang mở trên màn hình">
            <span className="test-timer-l"><span aria-hidden="true">⏱</span> Thời gian</span>
            <span className="mono test-timer-v"><Elapsed get={elapsed} /></span>
          </div>
        </>
      )}
      onJump={go}
      items={T.qs.map((q, i) => ({
        id: i, n: i + 1, flagged: !!q.card.flagged, current: i === T.cur,
        state: isAnswered(q) ? 'done' : 'todo',
      }))}
    />
  );

  if (T.submitted) {
    return (
      <TestResult T={T} navTitle={navTitle} navHead={navHead} onOverride={accept} resultRef={resultRef} onFlag={onFlag}>
        <PickActions qs={T.qs} busy={busy} setBusy={setBusy} toast={toast} label="Kiểm tra"
          onRetest={(keys) => startTest(T.types, keys.length, T.dir, keys)} studyCards={studyCards} />
        <button className="btn" type="button" onClick={() => setT(null)}>Tạo bài mới</button>
      </TestResult>
    );
  }

  const top = (
    <div className="learn-head test-head">
      <div>
        <h2 style={{ fontSize: 20, marginTop: 2 }}>{N} câu hỏi</h2>
      </div>
      <div className="test-head-r">
        {T.confirm ? (
          <span className="inline-confirm">
            Còn {N - answered} câu chưa làm.
            <button className="btn primary sm" type="button" disabled={busy} onClick={submit}>{busy ? 'Đang nộp…' : 'Vẫn nộp bài'}</button>
            <button className="btn sm" type="button" onClick={() => setT({ ...T, confirm: false })}>Làm tiếp</button>
          </span>
        ) : (
          <>
            <ConfirmTwiceBtn onConfirm={cancel}>Hủy và tạo lại</ConfirmTwiceBtn>
            <button className="btn primary sm" type="button" disabled={busy} onClick={askSubmit}>
              {busy ? 'Đang nộp…' : 'Nộp bài'}
            </button>
          </>
        )}
      </div>
    </div>
  );

  return (
    <div className="study-split">
    {nav}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
      {top}
      {/* One question at a time, in the test's order (already shuffled when the setting says so) */}
      <div className="learn test-one">
        <Question
          key={T.cur}
          q={T.qs[T.cur]}
          i={T.cur}
          N={N}
          card
          submitted={false}
          onFlag={onFlag}
          onAnswer={(v) => setAnswer(T.cur, v)}
          onEnter={() => go(T.cur + 1)}
          onOverride={() => {}}
        />
        <div className="q-nav-btns">
          <button className="btn" type="button" disabled={T.cur === 0} onClick={() => go(T.cur - 1)} title="Câu trước (phím ←)">
            <span aria-hidden="true">←</span> Câu trước
          </button>
          <span className="mono muted">{T.cur + 1} / {N}</span>
          {T.cur < N - 1 ? (
            <button className={'btn' + (isAnswered(T.qs[T.cur]) ? ' primary' : '')} type="button" onClick={() => go(T.cur + 1)} title="Câu sau (phím →)">
              Câu sau <span aria-hidden="true">→</span>
            </button>
          ) : (
            <button className="btn primary" type="button" disabled={busy} onClick={askSubmit}>Nộp bài</button>
          )}
        </div>
      </div>
    </div>
    </div>
  );
}

/**
 * A handed-in test: score, time, every question with the right / wrong answer (left list: right / wrong).
 * Used after handing in (children = the actions: redo the wrong ones...) and to open a test / a study round again
 * from "Lịch sử". The flag shown is the question's flag now (flags are kept per question, not per test).
 */
export function TestResult({ T, navTitle, navHead, onOverride, onFlag, resultRef, eyebrow = 'Kết quả', children }) {
  const N = T.qs.length;
  const answered = T.qs.filter((q) => toWire(q) != null).length;
  const right = T.qs.filter((q) => q.ok).length;
  const p = N ? Math.round((right / N) * 100) : 0;
  const jumpTo = (i) => document.getElementById('fcq' + i)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  return (
    <div className="study-split">
      <QuestionNav
        head={navTitle ? (
          <>
            {navTitle}
            <div className="mastery">
              <div className="row"><span>Đã trả lời</span><span className="mono">{answered} / {N}</span></div>
              <div className="bar answered"><i style={{ width: (N ? (answered / N) * 100 : 0) + '%' }} /></div>
            </div>
          </>
        ) : navHead}
        onJump={jumpTo}
        items={T.qs.map((q, i) => ({ id: i, n: i + 1, state: q.ok ? 'right' : 'wrong', flagged: !!q.card.flagged }))}
      />
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minWidth: 0 }}>
        <div className="panel result" ref={resultRef}>
          <div className="score" style={{ '--p': p }}>
            <div><strong className="mono">{p}%</strong><span className="muted" style={{ fontSize: 12 }}>{right}/{N} câu</span></div>
          </div>
          <div className="stats">
            <p className="eyebrow">{eyebrow}</p>
            <h2 style={{ fontSize: 22 }}>
              {p >= 90 ? 'Xuất sắc, bạn nắm rất chắc' : p >= 70 ? 'Khá tốt, ôn thêm vài thẻ nữa' : p >= 50 ? 'Đạt, nhưng cần ôn thêm' : 'Cần ôn lại bộ thẻ này'}
            </h2>
            <div className="line">
              {Object.keys(TYPE_LABEL).map((t) => {
                const qs = T.qs.filter((q) => q.type === t);
                return qs.length ? <span key={t}>{TYPE_LABEL[t]}: <b className="mono">{qs.filter((q) => q.ok).length}/{qs.length}</b></span> : null;
              })}
              {T.durationMs != null && <span>Thời gian: <b className="mono">{fmtTime(T.durationMs)}</b></span>}
            </div>
            {children && <div className="actions">{children}</div>}
          </div>
        </div>
        <div className="qlist">
          {T.qs.map((q, i) => (
            <Question key={i} q={q} i={i} N={N} submitted
              onAnswer={() => {}} onEnter={() => {}} onOverride={() => onOverride?.(i)} onFlag={onFlag} />
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * Result-page "ôn lại" box: pick which questions (the wrong ones, the ones flagged now, or both: no duplicates),
 * then make a new test of them or a subset of them.
 * label: where they come from, in the subset's name ("Kiểm tra", "Bài 2", "Lượt 3").
 */
export function PickActions({ qs, busy, setBusy, toast, label, onRetest, studyCards }) {
  const [use, setUse] = useState({ wrong: true, flag: true });
  const uniq = (list) => [...new Set(list.map((q) => q.card.key))];
  const wrong = uniq(qs.filter((q) => !q.ok));
  const flagged = uniq(qs.filter((q) => q.card.flagged));
  if (!wrong.length && !flagged.length) return null;
  const on = { wrong: use.wrong && wrong.length > 0, flag: use.flag && flagged.length > 0 };
  const keys = [...new Set([...(on.wrong ? wrong : []), ...(on.flag ? flagged : [])])];
  const name = (on.wrong && on.flag ? 'Câu sai + gắn cờ' : on.flag ? 'Câu gắn cờ' : 'Câu sai') + ' · ' + label;
  const run = (fn) => async () => {
    setBusy(true);
    try { await fn(); } catch (e) { toast?.(e.message); } finally { setBusy(false); }
  };
  const chip = (k, text) => (
    <button type="button" className="btn sm toggle" aria-pressed={on[k]} onClick={() => setUse((u) => ({ ...u, [k]: !on[k] }))}>
      <span aria-hidden="true">{on[k] ? '✓' : '+'}</span> {text}
    </button>
  );
  return (
    <div className="pick-box">
      <div className="pick-row">
        <span className="eyebrow">Ôn lại</span>
        {wrong.length > 0 && chip('wrong', wrong.length + ' câu sai')}
        {flagged.length > 0 && chip('flag', '⚑ ' + flagged.length + ' câu gắn cờ')}
        <span className="muted pick-n">{keys.length ? '= ' + keys.length + ' câu' : 'Chưa chọn câu nào'}</span>
      </div>
      <div className="pick-row">
        {onRetest && (
          <button className="btn primary" type="button" disabled={busy || !keys.length} onClick={run(() => onRetest(keys))}>
            Kiểm tra {keys.length || ''} câu này
          </button>
        )}
        {studyCards && (
          <button className="btn" type="button" disabled={busy || !keys.length} title="Tạo bộ con gồm các câu đã chọn rồi mở bộ con đó"
            onClick={run(() => studyCards(keys, name))}>
            Tạo bộ con {keys.length || ''} câu
          </button>
        )}
      </div>
    </div>
  );
}

/** A handed-in test from the server (GET …/tests/{id}) as shown by TestResult; null if none of its questions is left. */
export function testFromServer(d, cards) {
  const t = restoreDoc(docFromServer(d, null).doc, cards);
  if (!t) return null;
  const ok = new Map(d.answers.map((a) => [a.position, !!a.isCorrect]));
  return { ...t, submitted: true, durationMs: d.test.durationMs, qs: t.qs.map((q) => ({ ...q, ok: ok.get(q.pos) || false })) };
}

function TestSetup({ set, TS, setTS, onStart, kind, busy }) {
  const n = set.cards.length;
  const choices = set.cards.filter(isChoice).length;
  const [count, setCount] = useState(String(Math.min(TS.count || n, n)));
  const [types, setTypes] = useState(TS.types);
  const [dir, setDir] = useState(TS.dir);
  const [err, setErr] = useState('');
  const flaggedN = set.cards.filter((c) => c.flagged).length;
  const [mix, setMix] = useState(() => readShuffle(kind, 'test'));
  const setMixPref = (k) => (e) => { const m = { ...mix, [k]: e.target.checked }; setMix(m); writeShuffle(kind, m, 'test'); };
  const [flagOnly, setFlagOnly] = useState(false);
  const max = flagOnly && flaggedN ? flaggedN : n;

  useEffect(() => { setCount(String(Math.min(TS.count || n, n))); }, [n]);

  const begin = () => {
    const c = Math.max(1, Math.min(max, parseInt(count, 10) || max));
    const list = Object.keys(types).filter((k) => types[k]);
    if (!list.length && choices < n) { setErr('Chọn ít nhất một loại câu hỏi.'); return; }
    setTS({ count: c, types, dir });
    setErr('');
    onStart(list.length ? list : ['mc'], c, dir, null, flagOnly && flaggedN > 0).catch((e) => setErr(e.message));
  };
  const check = (key) => (e) => setTypes((t) => ({ ...t, [key]: e.target.checked }));

  return (
    <div className="panel" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div><p className="eyebrow">Bài kiểm tra</p><h2 style={{ fontSize: 22, marginTop: 4 }}>Kiểm tra toàn bộ {n} câu</h2></div>
      <div className="setup">
        <div className="field">
          <label className="lbl" htmlFor="tCount">Số câu hỏi (tối đa {max})</label>
          <input id="tCount" type="number" min="1" max={max} value={count} onChange={(e) => setCount(e.target.value)} />
          <span className="muted" style={{ fontSize: 13 }}>Mặc định lấy tất cả, mỗi thẻ / câu một câu hỏi.</span>
          {flaggedN > 0 && (
            <label className="check" style={{ marginTop: 4 }}>
              <input type="checkbox" checked={flagOnly}
                onChange={(e) => { setFlagOnly(e.target.checked); setCount(String(e.target.checked ? flaggedN : n)); }} />
              {' '}⚑ Chỉ câu có cờ ({flaggedN})
            </label>
          )}
          <label className="check"><input type="checkbox" checked={mix.q} onChange={setMixPref('q')} /> Xáo trộn thứ tự câu hỏi</label>
          <label className="check"><input type="checkbox" checked={mix.opts} onChange={setMixPref('opts')} /> Xáo trộn đáp án của câu trắc nghiệm</label>
        </div>
        {/* Question types and direction only apply to Key - Answer cards */}
        {kind !== 'QUIZ' && choices < set.cards.length && (<>
        <div className="field">
          <span className="lbl">Loại câu hỏi (thẻ Key - Đáp án)</span>
          <div className="checks">
            <label><input type="checkbox" checked={types.mc} onChange={check('mc')} /> Trắc nghiệm 4 đáp án</label>
            <label><input type="checkbox" checked={types.tf} onChange={check('tf')} /> Đúng / Sai</label>
            <label><input type="checkbox" checked={types.written} onChange={check('written')} /> Tự luận (gõ đáp án)</label>
          </div>
          {choices > 0 && <span className="muted" style={{ fontSize: 13 }}>{choices} câu trắc nghiệm tự soạn luôn hỏi theo đáp án đã soạn.</span>}
        </div>
        <div className="field">
          <label className="lbl" htmlFor="tDir">Chiều hỏi</label>
          <select id="tDir" value={dir} onChange={(e) => setDir(e.target.value)}>
            <option value="k2a">Hỏi Key, trả lời đáp án</option>
            <option value="a2k">Hỏi đáp án, trả lời Key</option>
            <option value="mix">Trộn cả hai chiều</option>
          </select>
        </div>
        </>)}
      </div>
      <p className="status err" role="status">{err}</p>
      <div className="actions"><button className="btn primary" type="button" disabled={busy} onClick={begin}>{busy ? 'Đang tạo bài…' : 'Bắt đầu kiểm tra'}</button></div>
    </div>
  );
}

function Question({ q, i, N, submitted, onAnswer, onEnter, onOverride, onFlag, card }) {
  const fieldLbl = q.type === 'choice' ? 'Câu hỏi' : q.dir === 'k2a' ? 'Key' : 'Đáp án';
  const okText = q.type === 'flash' ? ['Đã thuộc', 'Chưa thuộc'] : ['Đúng', 'Sai'];
  const ansLbl = q.dir === 'k2a' ? 'đáp án' : 'Key';
  const st = submitted ? (q.ok ? ' is-right' : ' is-wrong') : '';
  const verdict = submitted
    ? <span className={'chip ' + (q.ok ? 'good' : 'bad')}>{q.ok ? okText[0] : okText[1]}</span>
    : <span className="chip">{TYPE_LABEL[q.type]}</span>;

  let body;
  if (q.type === 'choice') {
    const c = q.card;
    const toggle = (id) => {
      if (submitted) return;
      if (!c.multi) onAnswer([id]);
      else if (q.user.includes(id)) onAnswer(q.user.filter((x) => x !== id));
      // At most as many picks as right answers: a new pick replaces the oldest one
      else onAnswer([...q.user, id].slice(-c.correct.length));
    };
    body = (
      <>
        <p className="eyebrow">{c.multi ? <><b className="pick-n">Chọn {c.correct.length} đáp án</b>{!submitted && q.user.length ? ' · đã chọn ' + q.user.length + '/' + c.correct.length : ''}</> : 'Chọn đáp án đúng'}</p>
        <div className="opts">
          {q.opts.map((o, j) => {
            const mine = q.user.includes(o.id);
            let cls = '';
            if (submitted) { if (c.correct.includes(o.id)) cls = ' right'; else if (mine) cls = ' wrong'; }
            else if (mine) cls = ' picked';
            return (
              <button key={o.id} className={'opt' + cls} type="button" disabled={submitted} aria-pressed={mine} onClick={() => toggle(o.id)}>
                <span className="k">{j < 26 ? String.fromCharCode(65 + j) : j + 1}</span><span className="t">{o.text}</span>
              </button>
            );
          })}
        </div>
      </>
    );
  } else if (q.type === 'mc') {
    body = (
      <>
        <p className="eyebrow">Chọn {ansLbl} đúng</p>
        <div className="opts">
          {q.opts.map((o, j) => {
            let cls = '';
            if (submitted) { if (o.id === q.card.key) cls = ' right'; else if (o.id === q.user) cls = ' wrong'; }
            else if (o.id === q.user) cls = ' picked';
            return (
              <button key={o.id} className={'opt' + cls} type="button" disabled={submitted} aria-pressed={o.id === q.user} onClick={() => onAnswer(o.id)}>
                <span className="k">{String.fromCharCode(65 + j)}</span><span className="t">{o.text}</span>
              </button>
            );
          })}
        </div>
      </>
    );
  } else if (q.type === 'flash') {
    body = <div className="tf-statement"><span className="eyebrow">Đáp án</span><span>{q.answer}</span></div>;
  } else if (q.type === 'tf') {
    const btn = (val, label) => {
      let cls = '';
      if (submitted) { if (val === q.truth) cls = ' right'; else if (q.user === val) cls = ' wrong'; }
      else if (q.user === val) cls = ' picked';
      return (
        <button className={'opt' + cls} type="button" disabled={submitted} aria-pressed={q.user === val} onClick={() => onAnswer(val)}>
          {label}
        </button>
      );
    };
    body = (
      <>
        <div className="tf-statement"><span className="eyebrow">{ansLbl}</span><span>{q.shown}</span></div>
        <p className="eyebrow">{ansLbl[0].toUpperCase() + ansLbl.slice(1)} này có khớp không?</p>
        <div className="tf-btns">{btn(true, 'Đúng')}{btn(false, 'Sai')}</div>
      </>
    );
  } else {
    body = (
      <>
        <label className="eyebrow" htmlFor={'fcw' + i}>Gõ {ansLbl}</label>
        <div className="written">
          <input
            type="text"
            id={'fcw' + i}
            value={q.user || ''}
            disabled={submitted}
            autoComplete="off"
            placeholder="Nhập câu trả lời"
            onChange={(e) => onAnswer(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } }}
          />
        </div>
      </>
    );
  }

  let reveal = null;
  if (submitted && !q.ok && q.type !== 'flash') {
    reveal = (
      <div className="reveal">
        <span>Đáp án đúng: <b>{q.answer}</b></span>
        {q.near && <span className="chip">{q.near}</span>}
        {q.type === 'written' && q.user && <button className="btn sm" type="button" onClick={onOverride}>Tính là đúng</button>}
      </div>
    );
  } else if (submitted && q.type === 'tf' && !q.truth) {
    reveal = <div className="reveal muted"><span>{q.prompt} → <b>{q.answer}</b></span></div>;
  }
  const explain = submitted ? <Extras card={q.card} /> : null;

  return (
    <article className={(card ? 'q qcard' : 'q') + st} id={'fcq' + i}>
      <div className="q-head"><span className="mono">Câu {i + 1}/{N}</span><span className="q-head-r"><FlagBtn card={q.card} onFlag={onFlag} />{verdict}</span></div>
      <div>
        <p className="eyebrow">{fieldLbl}</p>
        {q.dir !== 'a2k' && <QImage value={q.card.img} className="in-q" />}
        {q.prompt && <div className="prompt" style={{ marginTop: 4 }}>{q.prompt}</div>}
      </div>
      {body}
      {reveal}
      {explain}
    </article>
  );
}
