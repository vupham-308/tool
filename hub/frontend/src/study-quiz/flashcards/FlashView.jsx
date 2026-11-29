import { useEffect, useState } from 'react';
import EmptyState from './EmptyState.jsx';
import { answerText, isChoice, isTyping, shuffle, sizeClass } from './utils.js';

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

  const byKey = (key) => set.cards.find((c) => c.key === key);
  const order = st.order.filter(byKey);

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

  const mark = (yes) => {
    c.known = yes;
    if (isChoice(c)) c.selected = yes ? [...c.correct] : [];
    commit();
    move(1);
  };

  return (
    <div className="fc-wrap">
      {tools}
      <button className={'flash' + (st.flipped ? ' flipped' : '')} type="button" aria-label="Lật thẻ" onClick={flip}>
        <span className="flash-inner">
          <span className="face front">
            <span className="face-top"><span className="eyebrow">{fl}</span>{tag}</span>
            <span className="face-body"><span className={'face-text ' + sizeClass(front)}>{front}</span></span>
          </span>
          <span className="face back">
            <span className="face-top"><span className="eyebrow">{bl}</span>{tag}</span>
            <span className="face-body"><span className={'face-text ' + sizeClass(back)}>{back}</span></span>
          </span>
        </span>
      </button>
      <p className="hint">Bấm vào thẻ hoặc <kbd>Space</kbd> để lật · <kbd>←</kbd> <kbd>→</kbd> để chuyển thẻ</p>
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
