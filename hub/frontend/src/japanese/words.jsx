// Vocabulary in the script: words underlined (lesson.json: line "w" = [[start, end, lemma, reading], ...], positions in
// the text without furigana; lesson "words" = { lemma: { r, pos, vi } }), a card with the meaning, saving to flashcards.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { sentenceEnds } from './sentences.js';
import { createPortal } from 'react-dom';
import { readAuth } from '../shared/auth.js';
import { SUGGESTED, addToNewSet, addToSet, cardOf, editableSets, lastSet } from './deck.js';

const FURI = /\{([^|{}]+)\|([^{}]+)\}/g;

/** Pieces of a line: plain text (splittable) and furigana groups (kept whole), with positions in the plain text. */
function pieces(text) {
  const out = [];
  let last = 0;
  let at = 0;
  const plainPart = (s) => { for (const ch of s) { out.push({ s: at, e: at + ch.length, text: ch }); at += ch.length; } };
  for (const m of text.matchAll(FURI)) {
    if (m.index > last) plainPart(text.slice(last, m.index));
    out.push({ s: at, e: at + m[1].length, text: m[1], ruby: m[2] });
    at += m[1].length;
    last = m.index + m[0].length;
  }
  if (last < text.length) plainPart(text.slice(last));
  return out;
}

/** A script line: furigana (or not) + underlined words; clicking a word calls onWord(mark, element). */
export function ScriptText({ text, ruby, marks, onWord, sentences = false }) {
  const ps = pieces(text);
  if (!sentences) return renderPieces(ps, ruby, marks, onWord);
  let i = 0;
  return sentenceEnds(ps.map(p => p.text).join('')).map(end => {
    const first = i;
    while (i < ps.length && ps[i].s < end) i++;
    const group = marks?.filter(([s]) => s >= ps[first]?.s && s < end);
    return <span key={end} className="jp-reading-sentence">{renderPieces(ps.slice(first, i), ruby, group, onWord)}</span>;
  });
}

function renderPieces(ps, ruby, marks, onWord) {
  const render = (p, k) => (p.ruby && ruby ? <ruby key={k}>{p.text}<rt>{p.ruby}</rt></ruby> : <span key={k}>{p.text}</span>);
  if (!marks?.length || !onWord) return <>{ps.map(render)}</>;
  const out = [];
  let i = 0;
  for (const m of marks) {
    const [s, e] = m;
    while (i < ps.length && ps[i].s < s) out.push(render(ps[i], i++));
    const inner = [];
    while (i < ps.length && ps[i].s < e) inner.push(render(ps[i], i++));
    if (!inner.length) continue;
    out.push(
      <span key={'w' + s} className="w" role="button" tabIndex={-1} data-lemma={m[2]}
        onClick={(ev) => { ev.stopPropagation(); onWord(m, ev.currentTarget); }}>
        {inner}
      </span>,
    );
  }
  while (i < ps.length) out.push(render(ps[i], i++));
  return <>{out}</>;
}

/* ---------------- speaking ---------------- */

export const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

// Japanese voices on this device: ones on the device first (Chrome's "Google 日本語" goes over the network and
// sometimes stays silent), then online ones. Chrome fills the list late: read it again when it changes.
let voices = null;
function jaVoices() {
  if (voices) return voices;
  const all = window.speechSynthesis.getVoices().filter((v) => v.lang?.replace('_', '-').startsWith('ja'));
  if (!all.length) return [];
  return (voices = [...all.filter((v) => v.localService), ...all.filter((v) => !v.localService)]);
}
if (canSpeak()) window.speechSynthesis.addEventListener?.('voiceschanged', () => { voices = null; });

// Words wait in a queue and are read one after another, each to its end: clicking fast never cuts one off.
// Nothing calls speechSynthesis.cancel() (Chrome often swallows what is spoken right after it).
const queue = [];
let current = null;   // the utterance being read: Chrome drops one that is garbage-collected before it ends
let watchdog = 0;
const MAX_QUEUE = 20;

// Keeping the sound output awake. Before the lesson audio has played, the speakers / headset are asleep and a short
// word is over before they wake up (heard nothing; after play + pause it works). A near-silent tone from the page
// keeps the output open while words are read, and a little after.
let ctx = null;
let hum = null;
let sleepTimer = 0;
const WAKE_MS = 350;   // the first word waits this long for the output to wake
function wake() {
  clearTimeout(sleepTimer);
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return 0;
  if (!ctx) ctx = new AC();
  let wait = ctx.state === 'running' && hum ? 0 : WAKE_MS;
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  if (!hum) {
    const gain = ctx.createGain();
    gain.gain.value = 0.0005;   // far below hearing, but not digital silence (some devices sleep on silence)
    hum = ctx.createOscillator();
    hum.frequency.value = 30;
    hum.connect(gain).connect(ctx.destination);
    hum.start();
  }
  return wait;
}
function sleepSoon() {
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    if (current || queue.length) return;
    hum?.stop(); hum = null;
    ctx?.suspend().catch(() => {});
  }, 8000);
}

let waking = false;
function next() {
  if (current || waking) return;
  if (!queue.length) { sleepSoon(); return; }
  const wait = wake();
  // Chrome fills the voice list a moment after the page opens: give it a little time on the first word
  const noVoices = !window.speechSynthesis.getVoices().length;
  const delay = Math.max(wait, noVoices ? 500 : 0);
  if (!delay) { read(queue.shift(), 0); return; }
  waking = true;
  setTimeout(() => { waking = false; if (!current && queue.length) read(queue.shift(), 0); }, delay);
}

function read(entry, n) {
  const { text, volume } = entry;
  const syn = window.speechSynthesis;
  const list = jaVoices();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP';
  u.rate = 0.9;
  u.volume = volume;
  if (list[n]) u.voice = list[n];
  let started = false;
  const done = (retry) => {
    if (current !== u) return;
    clearTimeout(watchdog);
    current = null;
    // this voice failed: try the next Japanese voice (past the end = the browser's default), else the next word
    if (retry && n < list.length) setTimeout(() => read(entry, n + 1), 80); else setTimeout(next, 60);
  };
  u.onstart = () => {
    started = true;
    clearTimeout(watchdog);
    // Chrome sometimes never fires "end": give up on it well after the word must have finished
    watchdog = setTimeout(() => done(false), 1500 + text.length * 400);
  };
  u.onend = () => done(false);
  u.onerror = (e) => done(e.error !== 'interrupted' && e.error !== 'canceled');
  current = u;
  if (syn.paused) syn.resume();
  syn.speak(u);
  // Never started (seen with online voices, or a stuck engine): try another voice
  watchdog = setTimeout(() => { if (!started) { syn.cancel(); done(true); } }, 2500);
}

/** Reads a Japanese word aloud with the browser's voice, after any words still waiting (no speech support: nothing). */
export function speak(text, volume = 1) {
  if (!canSpeak() || !text) return;
  const level = Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1;
  if (level === 0) return;
  if (queue.length >= MAX_QUEUE) return;
  queue.push({ text, volume: level });
  next();
}

/* ---------------- word card ---------------- */

/**
 * The meaning of a clicked word, placed under it inside the script box; above it when there is no room below
 * (last lines), and the box scrolls if it fits neither way.
 * word: { lemma, r, pos, vi }; sentence / where: shown on the flashcard.
 */
export function WordCard({ word, top, above, left, sentence, where, onClose }) {
  const ref = useRef(null);
  const [y, setY] = useState(top);

  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.offsetParent;
    if (!box) return;
    const h = el.offsetHeight;
    const viewTop = box.scrollTop;
    const viewBottom = viewTop + box.clientHeight;
    if (top + h <= viewBottom) { setY(top); return; }                       // fits under the word
    if (above != null && above - h >= viewTop) { setY(above - h); return; }  // fits above it
    setY(top);                                                               // neither: bring it into view
    box.scrollTo({ top: top + h - box.clientHeight + 8, behavior: 'smooth' });
  }, [top, above]);
  const [adding, setAdding] = useState(false);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest?.('.w, .deck')) onClose(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [onClose]);

  return (
    <>
      <div ref={ref} className="wcard" style={{ top: y, left }} role="dialog" aria-label={`Nghĩa của ${word.lemma}`}>
        <div className="wcard-head">
          <span className="wlemma" lang="ja">{word.lemma}</span>
          {word.r && word.r !== word.lemma && <span className="wread" lang="ja">{word.r}</span>}
          {canSpeak() && (
            <button type="button" className="wbtn" onClick={() => speak(word.r || word.lemma)} title="Đọc" aria-label="Đọc từ này">
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h2.5L9 3v10L5.5 10H3z" fill="currentColor"/><path d="M11 5.5q1.5 2.5 0 5M12.8 3.8q3 4.2 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
            </button>
          )}
        </div>
        <div className="wvi">{word.vi}</div>
        <div className="wcard-foot">
          <span className="wpos">{word.pos}</span>
          <button type="button" className="btn small" onClick={(e) => { const el = e.currentTarget; setAdding((a) => (a ? null : el)); }}>+ Flashcard</button>
        </div>
      </div>
      {adding && <DeckDialog cards={[cardOf(word, sentence, where)]} anchor={adding} onClose={() => setAdding(null)} />}
    </>
  );
}

/* ---------------- choose a set ---------------- */

const NEW = 'new';

/**
 * Small popup under the button that opened it (anchor): pick one of the user's flashcard sets (the last one ticked) or
 * create one, then add the cards (one word or several). Closes on a click outside it or Esc.
 */
export function DeckDialog({ cards, anchor, onClose }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const signedIn = !!readAuth();
  const [sets, setSets] = useState(null);
  const [pick, setPick] = useState(null);
  const [name, setName] = useState(SUGGESTED);
  const [all, setAll] = useState(false);   // false: only "Tạo bộ mới" + the set saved to last time (else the first one)
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok, text }

  useEffect(() => {
    if (!signedIn) return;
    editableSets().then((list) => {
      setSets(list);
      const last = lastSet();
      setPick(list.some((s) => s.id === last) ? last : list[0]?.id || NEW);
      // Suggest the usual name only when the user does not have it yet
      if (list.some((s) => s.name === SUGGESTED)) setName('');
    }).catch((e) => setMsg({ ok: false, text: e.message }));
  }, [signedIn]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    // The anchor toggles the popup itself
    const onDown = (e) => { if (!ref.current?.contains(e.target) && !anchor?.contains(e.target)) onClose(); };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [onClose, anchor]);

  // Under the button (above it when there is no room below), kept inside the window; follows it on scroll
  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      if (!el || !anchor?.isConnected) return;
      const r = anchor.getBoundingClientRect();
      const w = el.offsetWidth;
      const h = el.offsetHeight;
      const left = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
      const below = r.bottom + 8;
      const top = below + h <= window.innerHeight - 8 || r.top - 8 - h < 8 ? below : r.top - 8 - h;
      const next = { top: Math.round(Math.max(8, top)), left: Math.round(left) };
      setPos((p) => (p && p.top === next.top && p.left === next.left ? p : next));
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  });

  // The set shown when the list is folded: the one saved to last time, else the most recently changed one
  const home = sets?.some((s) => s.id === lastSet()) ? lastSet() : sets?.[0]?.id;

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (pick === NEW) {
        const set = await addToNewSet(name, cards);
        setMsg({ ok: true, text: `Đã tạo bộ “${set.name}” và thêm ${cards.length > 1 ? cards.length + ' từ' : 'từ'}.` });
      } else {
        const r = await addToSet(pick, cards);
        const all = cards.length > 1 ? 'các từ này' : 'từ này';
        setMsg({ ok: true, text: !r.added ? `“${r.name}” đã có ${all}.`
          : `Đã thêm ${cards.length > 1 ? r.added + ' từ ' : ''}vào “${r.name}”${r.added < cards.length ? ` (bỏ qua ${cards.length - r.added} từ đã có)` : ''}.` });
      }
      setTimeout(onClose, 1100);
    } catch (e) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div ref={ref} className="deck" role="dialog" aria-label="Thêm vào flashcard"
      style={pos ? { top: pos.top, left: pos.left } : { visibility: 'hidden', top: 0, left: 0 }}>
        <h3>Thêm vào flashcard</h3>
        {cards.length === 1
          ? <p className="deck-card"><b lang="ja">{cards[0].prompt}</b> — {cards[0].answer}</p>
          : <p className="deck-card"><b>{cards.length} từ:</b> <span lang="ja">{cards.map((c) => c.prompt).join('、')}</span></p>}
        {!signedIn ? (
          <p className="note">Đăng nhập để lưu từ vào bộ flashcard (Thẻ ôn tập).</p>
        ) : !sets ? (
          <p className="muted small">{msg ? '' : 'Đang tải các bộ…'}</p>
        ) : (
          <div className="deck-list" role="radiogroup" aria-label="Bộ flashcard">
            <label className="deck-row">
              <input type="radio" name="deck" checked={pick === NEW} onChange={() => setPick(NEW)} />
              <span className="deck-name">Tạo bộ mới</span>
            </label>
            {pick === NEW && (
              <input type="text" className="deck-input" value={name} placeholder="Tên bộ, ví dụ: Tiếng Nhật – Từ của tôi"
                onChange={(e) => setName(e.target.value)} autoFocus maxLength={200} />
            )}
            <div className={'deck-sets' + (all ? ' all' : '')}>
              {(all ? sets : sets.filter((s) => s.id === home || s.id === pick)).map((s) => (
                <label key={s.id} className="deck-row">
                  <input type="radio" name="deck" checked={pick === s.id} onChange={() => setPick(s.id)} />
                  <span className="deck-name">{s.name}</span>
                  <span className="muted small">{s.questionCount} thẻ{s.role === 'EDITOR' ? ' · được chia sẻ' : ''}</span>
                </label>
              ))}
            </div>
            {sets.length > 1 && (
              <button type="button" className="deck-more" onClick={() => setAll(!all)} aria-expanded={all}>
                {all ? 'Thu gọn' : `Xem tất cả (${sets.length} bộ)`}
              </button>
            )}
          </div>
        )}
        {msg && <p className={'small ' + (msg.ok ? 'deck-ok' : 'deck-bad')}>{msg.text}</p>}
        <div className="deck-actions">
          <button type="button" className="btn small ghost" onClick={onClose}>Đóng</button>
          {signedIn && sets && (
            <button type="button" className="btn small" disabled={busy || (pick === NEW && !name.trim())} onClick={save}>
              {busy ? 'Đang lưu…' : 'Thêm'}
            </button>
          )}
        </div>
    </div>,
    document.body,
  );
}
