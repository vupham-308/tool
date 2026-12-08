import { useEffect, useMemo, useRef, useState } from 'react';
import EmptyState from './EmptyState.jsx';
import { answerText, isChoice, isTyping, shuffle, sizeClass } from './utils.js';
import {
  LANG_NAMES, loadPrefs, rankVoices, savePrefs, sideLang, speak, speechSupported, speechText, stopSpeaking, watchVoices,
} from './speech.js';

// "Microsoft Nanami Online (Natural) - Japanese (Japan)" -> "Nanami Online (Natural)"
const shortVoice = (name) => name.replace(/^Microsoft\s+/i, '').replace(/\s+-\s+.*$/, '');

export default function FlashView({ set, commit, active, preset, onTab, toast, onReset }) {
  const [opts, setOpts] = useState({ shuffle: false, reverse: false, onlyUnknown: false });
  const build = (o) => {
    let cards = set.cards;
    if (o.onlyUnknown) cards = cards.filter((c) => !c.known);
    const ids = cards.map((c) => c.key);
    return o.shuffle ? shuffle(ids) : ids;
  };
  const [st, setSt] = useState(() => ({ order: preset && preset.length ? preset : build(opts), i: 0, flipped: false, done: false }));
  const [resetting, setResetting] = useState(false);
  // Drag the card: right = known, left = not known. dx is the live offset; fly is the side it is leaving to.
  const [drag, setDrag] = useState({ dx: 0, fly: 0 });
  const ptr = useRef(null);
  const dragged = useRef(false); // the click that follows a drag must not flip the card

  const byKey = (key) => set.cards.find((c) => c.key === key);
  const order = st.order.filter(byKey);

  // Reading cards aloud (Web Speech). Each side (keys / answers) has one language for the whole set —
  // Japanese, Vietnamese or English — read with that language's voice. Multiple-choice questions are not read.
  const [tts, setTts] = useState(loadPrefs);
  const [allVoices, setAllVoices] = useState([]);
  const flash = set.cards.filter((c) => !isChoice(c));
  const langs = useMemo(() => ({ k: sideLang(flash.map((c) => c.k)), a: sideLang(flash.map((c) => answerText(c))) }),
    [set.cards, set.cards.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const canSpeak = speechSupported() && !!(langs.k || langs.a);
  const setPref = (p) => setTts((old) => { const n = { ...old, ...p }; savePrefs(n); return n; });
  const textFor = (c, side) => {
    if (!canSpeak || !c || isChoice(c) || !langs[side]) return '';
    return speechText(side === 'k' ? c.k : answerText(c), langs[side]);
  };
  const say = (c, side) => { const t = textFor(c, side); if (t) speak(t, langs[side], tts); };
  useEffect(() => (canSpeak ? watchVoices(setAllVoices) : undefined), [canSpeak]);
  useEffect(() => () => stopSpeaking(), []);
  // The side the visible face shows: the front is the key unless "Hiện đáp án trước"
  const cur = order.length && !st.done ? byKey(order[Math.min(st.i, order.length - 1)]) : null;
  const shownSide = !opts.reverse === !st.flipped ? 'k' : 'a';
  const shownText = textFor(cur, shownSide);
  useEffect(() => {
    if (!active || !tts.auto || !shownText) return;
    say(cur, shownSide);
  }, [active, tts.auto, shownText, shownSide, cur && cur.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // The set just got cards (e.g. from empty): rebuild the order
  useEffect(() => {
    if (st.order.length || st.done || !set.cards.length) return;
    const ids = build(opts);
    if (ids.length) setSt((s) => ({ ...s, order: ids }));
  });

  const rebuild = (o) => setSt({ order: build(o), i: 0, flipped: false, done: false });
  const flip = () => setSt((s) => ({ ...s, flipped: !s.flipped }));
  const move = (d) => setSt((s) => {
    if (s.done) return s;
    const len = s.order.filter(byKey).length;
    const n = s.i + d;
    if (n < 0) return s;
    return n >= len ? { ...s, done: true } : { ...s, i: n, flipped: false };
  });

  // Shortcuts: Space flips the card, arrows move between cards
  useEffect(() => {
    if (!active) return undefined;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return;
      if (e.key === ' ' && !e.target.closest('button')) { e.preventDefault(); flip(); }
      else if (e.key === 'ArrowRight') move(1);
      else if (e.key === 'ArrowLeft') move(-1);
      else if ((e.key === 'r' || e.key === 'R') && shownText) say(cur, shownSide);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  });

  if (!set.cards.length) return <EmptyState message="Bộ thẻ đang trống" onTab={onTab} />;

  const toggle = (key) => {
    const o = { ...opts, [key]: !opts[key] };
    setOpts(o);
    if (key === 'reverse') setSt((s) => ({ ...s, flipped: false }));
    else rebuild(o);
  };

  const reset = async () => {
    setResetting(true);
    try {
      await onReset();
      rebuild(opts);
    } catch (e) {
      toast(e.message);
    } finally {
      setResetting(false);
    }
  };

  const tools = (
    <div className="fc-tools">
      <button className="btn sm toggle" aria-pressed={opts.shuffle} type="button" onClick={() => toggle('shuffle')}>Trộn thẻ</button>
      <button className="btn sm toggle" aria-pressed={opts.reverse} type="button" onClick={() => toggle('reverse')}>Hiện đáp án trước</button>
      <button className="btn sm toggle" aria-pressed={opts.onlyUnknown} type="button" onClick={() => toggle('onlyUnknown')}>Chỉ thẻ chưa thuộc</button>
      <button className="btn sm ghost" type="button" disabled={resetting} onClick={reset}>Đặt lại tiến độ</button>
      {canSpeak && (
        <>
          <button className="btn sm toggle" aria-pressed={tts.auto} type="button" onClick={() => setPref({ auto: !tts.auto })}>Tự đọc</button>
          {[...new Set([langs.k, langs.a].filter(Boolean))].map((lang) => {
            const list = rankVoices(allVoices, lang);
            const chosen = tts.voices[lang] || '';
            return (
              <select key={lang} className="fc-voice" aria-label={'Giọng đọc ' + LANG_NAMES[lang]}
                value={list.some((v) => v.name === chosen) ? chosen : ''}
                onChange={(e) => setPref({ voices: { ...tts.voices, [lang]: e.target.value } })}>
                <option value="">
                  {LANG_NAMES[lang] + ': ' + (list.length ? shortVoice(list[0].name) : 'chưa có giọng trên máy')}
                </option>
                {list.map((v) => <option key={v.name} value={v.name}>{shortVoice(v.name)}{v.localService ? '' : ' · online'}</option>)}
              </select>
            );
          })}
        </>
      )}
    </div>
  );

  if (st.done || !order.length) {
    const k = set.cards.filter((c) => c.known).length;
    const left = set.cards.length - k;
    return (
      <div className="fc-wrap">
        {tools}
        <div className="panel empty" style={{ maxWidth: 700, width: '100%' }}>
          <p className="eyebrow">Hết lượt</p>
          <h2 style={{ fontSize: 22 }}>{order.length ? 'Bạn đã xem hết ' + order.length + ' thẻ' : 'Không còn thẻ chưa thuộc'}</h2>
          <p className="muted" style={{ margin: 0 }}>Đã thuộc {k}/{set.cards.length} thẻ{left ? ', còn ' + left + ' thẻ cần ôn' : ''}.</p>
          <div className="actions" style={{ justifyContent: 'center' }}>
            {left > 0 && (
              <button className="btn primary" type="button" onClick={() => { const o = { ...opts, onlyUnknown: true }; setOpts(o); rebuild(o); }}>
                Ôn {left} thẻ chưa thuộc
              </button>
            )}
            <button className="btn" type="button" onClick={() => { const o = { ...opts, onlyUnknown: false }; setOpts(o); rebuild(o); }}>
              Xem lại từ đầu
            </button>
            <button className="btn" type="button" onClick={() => onTab('test')}>Làm bài kiểm tra</button>
          </div>
        </div>
      </div>
    );
  }

  const i = Math.min(st.i, order.length - 1);
  const c = byKey(order[i]);
  // Multiple-choice question: the front is always the question, the back is the correct answer(s) + explanation
  const reverse = opts.reverse && !isChoice(c);
  const front = reverse ? c.a : c.k;
  const back = reverse ? c.k : answerText(c) + (isChoice(c) && c.explain ? '\n\n' + c.explain : '');
  const fl = isChoice(c) ? 'Câu hỏi' : reverse ? 'Đáp án' : 'Key';
  const bl = isChoice(c) ? 'Đáp án đúng' : reverse ? 'Key' : 'Đáp án';
  const tag = c.known ? <span className="known-tag">Đã thuộc</span> : <span />;
  // Speaker on each readable face (a span: the whole card is already a button)
  const speaker = (side) => (textFor(c, side) ? (
    <span className="speak-btn" role="button" tabIndex={0} aria-label={'Đọc ' + LANG_NAMES[langs[side]]} title="Đọc (phím R)"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); say(c, side); }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); say(c, side); } }}>
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4z" fill="currentColor" /><path d="M16 8.5a4.5 4.5 0 0 1 0 7M18.5 6a8 8 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
    </span>
  ) : null);
  const withSpeaker = (side) => { const s = speaker(side); return s ? <span className="face-tags">{s}{tag}</span> : tag; };
  const frontTag = withSpeaker(reverse ? 'a' : 'k');
  const backTag = withSpeaker(reverse ? 'k' : 'a');

  const mark = (yes) => {
    c.known = yes;
    if (isChoice(c)) c.selected = yes ? [...c.correct] : [];
    commit();
    move(1);
  };

  const SWIPE = 110; // px past which letting go marks the card
  const onDown = (e) => {
    if (e.button !== 0 || drag.fly) return;
    ptr.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const onMove = (e) => {
    const p = ptr.current;
    if (!p || p.id !== e.pointerId) return;
    const dx = e.clientX - p.x;
    if (!p.moved) {
      if (Math.abs(dx) < 8) return;
      if (Math.abs(e.clientY - p.y) > Math.abs(dx)) { ptr.current = null; return; } // vertical: let the page scroll
      p.moved = true;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    setDrag({ dx, fly: 0 });
  };
  const onUp = (e) => {
    const p = ptr.current;
    ptr.current = null;
    if (!p || !p.moved) return;
    dragged.current = true;
    setTimeout(() => { dragged.current = false; }, 0);
    const dx = e.clientX - p.x;
    if (Math.abs(dx) < SWIPE || e.type === 'pointercancel') { setDrag({ dx: 0, fly: 0 }); return; }
    const dir = dx > 0 ? 1 : -1;
    setDrag({ dx, fly: dir });
    setTimeout(() => { setDrag({ dx: 0, fly: 0 }); mark(dir > 0); }, 220);
  };
  // A drag must not also flip the card
  const onClick = (e) => {
    if (dragged.current || drag.fly) { e.preventDefault(); return; }
    flip();
  };
  const dx = drag.fly ? drag.fly * (window.innerWidth || 800) : drag.dx;
  const pull = Math.min(1, Math.abs(drag.dx) / SWIPE);
  const swipeStyle = drag.dx || drag.fly
    ? { transform: `translateX(${dx}px) rotate(${dx / 22}deg)`, transition: drag.fly ? 'transform .22s ease-in' : 'none' }
    : undefined;

  return (
    <div className="fc-wrap">
      {tools}
      <button className={'flash' + (st.flipped ? ' flipped' : '') + (drag.dx || drag.fly ? ' dragging' : '')} type="button"
        aria-label="Lật thẻ" onClick={onClick} style={swipeStyle}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {drag.dx !== 0 && (
          <span className={'swipe-stamp ' + (drag.dx > 0 ? 'yes' : 'no')} style={{ opacity: pull }} aria-hidden="true">
            {drag.dx > 0 ? 'Đã thuộc' : 'Chưa thuộc'}
          </span>
        )}
        <span className="flash-inner">
          <span className="face front">
            <span className="face-top"><span className="eyebrow">{fl}</span>{frontTag}</span>
            <span className="face-body"><span className={'face-text ' + sizeClass(front)}>{front}</span></span>
          </span>
          <span className="face back">
            <span className="face-top"><span className="eyebrow">{bl}</span>{backTag}</span>
            <span className="face-body"><span className={'face-text ' + sizeClass(back)}>{back}</span></span>
          </span>
        </span>
      </button>
      <p className="hint">Bấm vào thẻ hoặc <kbd>Space</kbd> để lật · kéo thẻ sang phải: đã thuộc, sang trái: chưa thuộc · <kbd>←</kbd> <kbd>→</kbd> để chuyển thẻ{canSpeak ? <> · <kbd>R</kbd> để nghe đọc</> : null}</p>
      <div className="fc-nav">
        <button className="btn" type="button" aria-label="Thẻ trước" disabled={i === 0} onClick={() => move(-1)}>←</button>
        <button className="btn mark-no" type="button" onClick={() => mark(false)}>Chưa thuộc</button>
        <span className="fc-count mono">{i + 1} / {order.length}</span>
        <button className="btn mark-yes" type="button" onClick={() => mark(true)}>Đã thuộc</button>
        <button className="btn" type="button" aria-label="Thẻ sau" onClick={() => move(1)}>→</button>
      </div>
    </div>
  );
}
