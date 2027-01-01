import { Fragment, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { plain } from './furigana.jsx';
import { ScriptText, WordCard, speak } from './words.jsx';
import { lineTimed, lineTime } from './playerTiming.js';
import { synthesizeAlpha } from './alpha.js';

const MODES = [
  { id: 'hide', name: 'Ẩn' },
  { id: 'plain', name: 'Chữ' },
  { id: 'furi', name: 'Furigana' },
];
const PREF = 'jp-choukai-player';
const loadPref = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };

const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

const RATES = [0.25, 0.5, 0.75, 0.9, 1];   // the speed buttons
const NUDGE = 0.1;                          // seconds per −/+ press in the time editor
const sec2 = (x) => x.toFixed(2);

/**
 * Audio of one track + its script; the line being spoken is highlighted and kept in view.
 * script: lines with their times (from the japanese service's database; lesson.json on R2 has none).
 * onSaveTiming(lines): admins only (null for everyone else): saves { <line index>: [start, end] } for every line.
 */
export default function Player({ script, ...props }) {
  const text = JSON.stringify(script.map(line => plain(line.t || '')));
  return <AlphaPlayer key={text} text={text} script={script} {...props} />;
}

function AlphaPlayer({ text, script, ref, words, where, concealedSpeakers }) {
  const [track, setTrack] = useState(null);
  const [error, setError] = useState(false);
  const abort = useRef(null);
  const url = useRef('');
  const player = useRef(null);
  const requested = useRef(null);
  useEffect(() => () => {
    abort.current?.abort();
    if (url.current) URL.revokeObjectURL(url.current);
  }, []);
  async function load(action) {
    requested.current = action;
    if (track?.loading) return;
    const controller = new AbortController();
    abort.current = controller;
    setError(false);
    setTrack({ loading: true });
    try {
      const {audio, timing} = await synthesizeAlpha(JSON.parse(text), controller.signal);
      if (controller.signal.aborted) return;
      url.current = URL.createObjectURL(audio);
      setTrack({ src: url.current, timing });
    } catch {
      if (!controller.signal.aborted) {
        setError(true);
        setTrack(null);
      }
    }
  }
  useImperativeHandle(ref, () => ({
    playPart(part) {
      if (track?.src) player.current?.playPart(part);
      else {
        load({part});
      }
    },
  }));
  useEffect(() => {
    if (track?.src && requested.current) {
      const {part,line} = requested.current;
      requested.current = null;
      if (part != null) player.current?.playPart(part);
      else player.current?.playLine(line ?? 0);
    }
  }, [track]);
  const timedScript = useMemo(() => track?.timing ? script.map((line, index) => ({
    ...line, start: track.timing[index][0], end: track.timing[index][1],
  })) : script, [script, track]);
  if (!script.length) return <p className="muted">Chưa có lời thoại để tạo bài nghe.</p>;
  return <>
    {track?.loading && <p role="status">Đang tạo bài nghe bằng giọng Alpha…</p>}
    {error && <p role="alert">Chưa tải được bài nghe bằng giọng Alpha.</p>}
    <TimedPlayer ref={player} src={track?.src} script={timedScript} words={words} where={where}
      prepare={load} concealedSpeakers={concealedSpeakers} />
  </>;
}

function TimedPlayer({ ref, src, script: given, onSaveTiming, words, where, prepare, concealedSpeakers = [], showTiming = false }) {
  // Time editor (admins): changes wait in draft until "Lưu"; playing and highlighting use them right away
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(null);   // { <line index>: [start, end] } changed and not saved yet
  const [saving, setSaving] = useState(false);
  const [editMsg, setEditMsg] = useState('');
  const script = useMemo(() => (draft
    ? given.map((l, i) => (draft[i] ? { ...l, start: draft[i][0], end: draft[i][1] } : l))
    : given), [given, draft]);

  const audio = useRef(null);
  const box = useRef(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pref, setPref] = useState(() => {
    const p = { rate: 1, volume: 1, muted: false, mode: 'hide', loop: false, ...loadPref() };
    // a speed saved from the old slider (e.g. 0.8): the nearest button
    p.rate = RATES.reduce((a, b) => (Math.abs(b - p.rate) < Math.abs(a - p.rate) ? b : a));
    return p;
  });
  const [card, setCard] = useState(null);   // the word whose meaning is shown
  const stopAt = useRef(null); // "Nghe đoạn này": pause at the end of that part
  const loopLine = useRef(null); // index of the line "Lặp câu" repeats
  const gapTimer = useRef(0);    // "Lặp câu": the 1 s pause before the line starts again
  const [gap, setGap] = useState(false);
  const timed = script.length > 0 && script.every(lineTimed);

  useEffect(() => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* ignore */ } }, [pref]);
  useEffect(() => { if (audio.current) audio.current.playbackRate = pref.rate; }, [pref.rate]);
  useEffect(() => { if (audio.current) { audio.current.volume = pref.volume; audio.current.muted = pref.muted; } }, [pref.volume, pref.muted]);

  let active = -1;
  if (timed) for (let i = 0; i < script.length; i++) if (script[i].start <= t + 0.05) active = i;

  const cancelGap = () => { clearTimeout(gapTimer.current); gapTimer.current = 0; setGap(false); };
  useEffect(() => () => clearTimeout(gapTimer.current), []);
  useEffect(() => { if (!pref.loop) cancelGap(); }, [pref.loop]);

  // End of the repeated line: stop, go back to its start, wait 1 s, play it again
  const LOOP_GAP_MS = 1000;
  const repeatAfterGap = useCallback((start) => {
    const a = audio.current;
    if (!a || gapTimer.current) return;
    a.pause();
    a.currentTime = start;
    setT(start);
    setGap(true);
    gapTimer.current = setTimeout(() => {
      gapTimer.current = 0;
      setGap(false);
      a.play().catch(() => {});
    }, LOOP_GAP_MS);
  }, []);

  const syncPlayback = useCallback((a, ended = false) => {
    const now = a.currentTime;
    if (!a.paused || ended) {
      if (stopAt.current != null && (ended || now >= stopAt.current)) {
        stopAt.current = null;
        a.pause();
      } else if (pref.loop && timed) {
        loopLine.current ??= Math.max(0, script.findLastIndex((line) => line.start <= now + 0.05));
        const line = script[loopLine.current];
        if (line && (ended || now >= line.end)) {
          repeatAfterGap(line.start);
          return;
        }
        if (line && now < line.start - 0.3) a.currentTime = line.start;
      }
    }
    setT(a.currentTime);
  }, [pref.loop, timed, script, repeatAfterGap]);

  // The media events also check playback bounds when background tabs suspend animation frames.
  useEffect(() => {
    if (!playing) return;
    let id;
    const tick = () => {
      const a = audio.current;
      if (!a || a.paused) return;
      syncPlayback(a);
      if (!a.paused) id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, syncPlayback]);

  const seek = useCallback((sec, play = true) => {
    const a = audio.current;
    if (!a) return;
    clearTimeout(gapTimer.current); gapTimer.current = 0; setGap(false);
    a.currentTime = Math.max(0, sec);
    setT(a.currentTime);
    if (play) a.play().catch(() => {});
  }, []);

  const playLine = (i) => {
    if (!src) { prepare({line:i}); return; }
    if (!timed || !script[i]) return;
    stopAt.current = null;
    loopLine.current = i;
    seek(script[i].start);
  };

  useImperativeHandle(ref, () => ({
    playLine,
    playPart(part) {
      const idx = script.map((l, i) => (l.part === part ? i : -1)).filter((i) => i >= 0);
      if (!idx.length || !timed) return;
      loopLine.current = null;
      stopAt.current = script[idx[idx.length - 1]].end;
      seek(script[idx[0]].start);
      box.current?.closest('.listen')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
  }));

  const toggle = () => {
    if (!src) { prepare({}); return; }
    const a = audio.current;
    if (!a) return;
    if (gapTimer.current) { cancelGap(); return; }   // pausing during the pause between repeats
    if (a.paused) { stopAt.current = null; a.play().catch(() => {}); } else a.pause();
  };
  // Copying a selection of the script: the text without furigana, "A: …" per line
  const copySelection = (e) => {
    const sel = window.getSelection();
    if (!sel?.rangeCount || sel.isCollapsed) return;
    const div = document.createElement('div');
    div.appendChild(sel.getRangeAt(0).cloneContents());
    div.querySelectorAll('rt, .hint, .wcard, .line-time').forEach((n) => n.remove());
    const lines = [...div.querySelectorAll('.line')];
    const text = lines.length
      ? lines.map((n) => { const sp = n.querySelector('.sp')?.textContent; const t = n.querySelector('.jt')?.textContent ?? n.textContent; return sp ? `${sp}: ${t}` : t; }).join('\n')
      : (div.querySelectorAll('.sp').forEach((n) => n.remove()), div.textContent);   // part of one line: its text only
    e.clipboardData.setData('text/plain', text.trim());
    e.preventDefault();
  };

  /* ---- time editor ---- */
  // Moving a boundary moves the neighbour too when the two lines touched (end of one = start of the next)
  const setTime = (i, which, value) => {
    const v = Math.max(0, Math.round(value * 1000) / 1000);
    setDraft((d) => {
      const next = { ...d };
      const get = (k) => next[k] || [script[k].start, script[k].end];
      const [s0, e0] = get(i);
      if (which === 0) {
        if (v >= e0) return d;
        next[i] = [v, e0];
        if (i > 0 && Math.abs(get(i - 1)[1] - s0) < 0.05 && v > get(i - 1)[0]) next[i - 1] = [get(i - 1)[0], v];
      } else {
        if (v <= s0) return d;
        next[i] = [s0, v];
        if (i + 1 < script.length && Math.abs(get(i + 1)[0] - e0) < 0.05 && v < get(i + 1)[1]) next[i + 1] = [v, get(i + 1)[1]];
      }
      return next;
    });
    setEditMsg('');
  };
  const hearLine = (i) => { playLine(i); stopAt.current = script[i].end; };
  const changed = draft ? Object.keys(draft).length : 0;
  const saveTimes = async () => {
    const lines = {};
    script.forEach((l, i) => { if (typeof l.start === 'number') lines[i] = [l.start, l.end]; });
    setSaving(true);
    setEditMsg('');
    try {
      await onSaveTiming(lines);
      setDraft(null);
      setEditMsg(`Đã lưu thời gian ${changed} câu.`);
    } catch (e) {
      setEditMsg(e.message || 'Không lưu được.');
    } finally {
      setSaving(false);
    }
  };

  const step = (d) => playLine(Math.min(script.length - 1, Math.max(0, (active < 0 ? 0 : active) + d)));

  // Keep the spoken line in view inside the script box (not the whole page)
  useEffect(() => {
    if (active < 0 || !box.current) return;
    const el = box.current.querySelector(`[data-i="${active}"]`);
    if (!el) return;
    const b = box.current;
    // Position of the line inside the box's scrolled content (rects: independent of offsetParent)
    const top = el.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop;
    const view = top - b.scrollTop;
    // Keep it in the upper third: follow as soon as it leaves the band, so nobody has to scroll by hand
    if (view < b.clientHeight * 0.15 || view + el.offsetHeight > b.clientHeight * 0.6) {
      b.scrollTo({ top: Math.max(0, top - b.clientHeight / 3), behavior: 'smooth' });
    }
  }, [active, pref.mode]);

  // Lines move when the script mode changes: close the meaning card
  useEffect(() => setCard(null), [pref.mode]);

  // A word clicked: show its meaning under it (clicked again: hide it); read it aloud only when the audio is not playing
  const openWord = (i, mark, el) => {
    const w = words?.[mark[2]];
    if (!w || !box.current) return;
    if (card?.key === `${i}-${mark[0]}`) { setCard(null); return; }
    const b = box.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const width = Math.min(300, box.current.clientWidth - 16);
    setCard({
      key: `${i}-${mark[0]}`,
      word: { lemma: mark[2], ...w },
      top: r.bottom - b.top + box.current.scrollTop + 6,
      above: r.top - b.top + box.current.scrollTop - 6,   // its bottom edge when it opens above the word
      left: Math.max(8, Math.min(r.left - b.left, box.current.clientWidth - width - 8)),
      sentence: plain(script[i].t),
    });
    if (audio.current?.paused !== false) speak(w.r || mark[2]);
  };

  // Keys: Space play / pause, ← → previous / next line, R repeat the line
  useEffect(() => {
    const on = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target.tagName;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.target.isContentEditable) return;
      if (e.key === ' ' && tag !== 'BUTTON' && e.target.getAttribute?.('role') !== 'button') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      else if (e.key === 'r' || e.key === 'R') { loopLine.current = active >= 0 ? active : null; setPref((p) => ({ ...p, loop: !p.loop })); }
    };
    document.addEventListener('keydown', on);
    return () => document.removeEventListener('keydown', on);
  });

  // Group lines by part (heading, 例, 1), 2)…)
  const groups = [];
  script.forEach((l, i) => {
    const g = groups[groups.length - 1];
    if (g && g.part === l.part) g.lines.push(i);
    else groups.push({ part: l.part, lines: [i] });
  });

  return (
    <div className="player">
      <audio ref={audio} src={src} preload="metadata"
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); e.currentTarget.playbackRate = pref.rate; e.currentTarget.volume = pref.volume; e.currentTarget.muted = pref.muted; }}
        onPlay={(e) => { setPlaying(true); syncPlayback(e.currentTarget); }}
        onPause={() => { setPlaying(false); setT(audio.current?.currentTime || 0); }}
        onEnded={(e) => {
          setPlaying(false);
          syncPlayback(e.currentTarget, true);
        }}
        onTimeUpdate={(e) => syncPlayback(e.currentTarget)} />

      <div className="controls">
        <button type="button" className="icon" onClick={() => step(-1)} title="Câu trước (←)" aria-label="Câu trước">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4v12M16 4l-9 6l9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
        </button>
        <button type="button" className="play" onClick={toggle} aria-label={playing || gap ? 'Tạm dừng' : 'Phát'} title="Phát / dừng (Space)">
          {playing || gap
            ? <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5" y="4" width="3.4" height="12" rx="1" fill="currentColor"/><rect x="11.6" y="4" width="3.4" height="12" rx="1" fill="currentColor"/></svg>
            : <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M6 3.8v12.4L16 10z" fill="currentColor"/></svg>}
        </button>
        <button type="button" className="icon" onClick={() => step(1)} title="Câu sau (→)" aria-label="Câu sau">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M15 4v12M4 4l9 6l-9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
        </button>
        <span className="time">{fmt(t)} / {fmt(dur)}</span>
        <input type="range" className="seek" min="0" max={dur || 0} step="0.1" value={Math.min(t, dur || 0)}
          aria-label="Vị trí" onChange={(e) => { stopAt.current = null; loopLine.current = null; seek(Number(e.target.value), playing); }} />
      </div>

      <div className="toolbar">
        <div className="rates" role="group" aria-label="Tốc độ">
          <span className="rates-label">Tốc độ</span>
          {RATES.map((r) => (
            <button key={r} type="button" aria-pressed={Math.abs(pref.rate - r) < 0.001}
              onClick={() => setPref((p) => ({ ...p, rate: r }))}>{r}×</button>
          ))}
        </div>
        <div className="speed vol">
          <button type="button" className="vol-btn" aria-pressed={pref.muted || pref.volume === 0}
            title={pref.muted ? 'Bật tiếng' : 'Tắt tiếng'} aria-label={pref.muted ? 'Bật tiếng' : 'Tắt tiếng'}
            onClick={() => setPref((p) => (p.volume === 0 ? { ...p, volume: 1, muted: false } : { ...p, muted: !p.muted }))}>
            <VolumeIcon level={pref.muted ? 0 : pref.volume} />
          </button>
          <input type="range" min="0" max="1" step="0.05" value={pref.muted ? 0 : pref.volume} aria-label="Âm lượng"
            onChange={(e) => { const volume = Number(e.target.value); setPref((p) => ({ ...p, volume, muted: false })); }} />
          <output>{Math.round((pref.muted ? 0 : pref.volume) * 100)}%</output>
        </div>
        <label className="check" title="Lặp lại câu đang nghe (R)">
          <input type="checkbox" checked={pref.loop} onChange={(e) => { loopLine.current = active >= 0 ? active : null; setPref((p) => ({ ...p, loop: e.target.checked })); }} />
          Lặp câu
        </label>
        <div className="seg" role="group" aria-label="Script">
          {MODES.map((m) => (
            <button key={m.id} type="button" aria-pressed={pref.mode === m.id} onClick={() => setPref((p) => ({ ...p, mode: m.id }))}>{m.name}</button>
          ))}
        </div>
        {onSaveTiming && timed && (
          <button type="button" className="btn small ghost" aria-pressed={edit} onClick={() => setEdit((x) => !x)}
            title="Admin: sửa thời điểm bắt đầu / kết thúc của từng câu">
            {edit ? 'Xong chỉnh thời gian' : 'Chỉnh thời gian'}
          </button>
        )}
      </div>

      {edit && (
        <div className="tbar" role="region" aria-label="Chỉnh thời gian">
          <span className="small">
            {changed ? `Đang sửa ${changed} câu, chưa lưu.` : 'Phát tới chỗ cần rồi bấm ⇤ / ⇥ để đặt đầu / cuối câu, hoặc −/+ để xê dịch 0,1 s.'}
          </span>
          <span className="tbar-actions">
            {editMsg && <span className="small muted" role="status">{editMsg}</span>}
            <button type="button" className="btn small ghost" disabled={!changed || saving} onClick={() => { setDraft(null); setEditMsg(''); }}>Hủy</button>
            <button type="button" className="btn small" disabled={!changed || saving} onClick={() => saveTimes()}>{saving ? 'Đang lưu…' : 'Lưu'}</button>
          </span>
        </div>
      )}
      <div ref={box} className={'script mode-' + (edit && pref.mode === 'hide' ? 'plain' : pref.mode) + (edit ? ' editing' : '')} aria-live="off" onCopy={copySelection}>
        {pref.mode === 'hide' && <p className="hint">Script đang ẩn để luyện nghe. Câu đang đọc vẫn sáng lên; bấm <b>Chữ</b> hoặc <b>Furigana</b> để xem.</p>}
        {groups.map((g, gi) => (
          <div key={gi} className="group">
            {g.part && <div className="gpart">{g.part}</div>}
            <div className="glines">
              {g.lines.map((i) => {
                const l = script[i];
                return (
                  <Fragment key={i}>
                  {/* A div, not a <button>: text in a button cannot be selected / copied */}
                  <div role="button" tabIndex={0} data-i={i}
                    onClick={() => { if (!window.getSelection()?.toString()) playLine(i); }}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); playLine(i); } }}
                    className={'line' + (i === active ? ' active' : '') + (l.sp ? '' : ' title') + (l.guess ? ' guess' : '') + (concealedSpeakers.includes(l.sp) ? ' concealed' : '') + (showTiming && timed ? ' with-timing' : '')}>
                    {showTiming && timed && <span className="line-time">{lineTime(l.start)} – {lineTime(l.end)}</span>}
                    {l.sp && <span className={'sp sp-' + l.sp}>{l.sp}</span>}
                    <span className="jt">
                      <ScriptText text={l.t} ruby={pref.mode === 'furi'} marks={pref.mode === 'hide' ? null : l.w}
                        onWord={(mark, el) => openWord(i, mark, el)} />
                    </span>
                  </div>
                  {edit && (
                    <div className={'tedit' + (draft?.[i] ? ' dirty' : '')}>
                      <TimeBox label="Đầu" value={l.start} now={t} onSet={(v) => setTime(i, 0, v)} />
                      <TimeBox label="Cuối" value={l.end} now={t} onSet={(v) => setTime(i, 1, v)} end />
                      <button type="button" className="tbtn" onClick={() => hearLine(i)} title="Nghe đúng câu này">▶ Nghe</button>
                    </div>
                  )}
                  </Fragment>
                );
              })}
            </div>
          </div>
        ))}
        {card && pref.mode !== 'hide' && (
          <WordCard key={card.key} word={card.word} top={card.top} above={card.above} left={card.left} sentence={card.sentence} where={where}
            onClose={() => setCard(null)} />
        )}
      </div>
      {!timed && <p className="note small">Bài này chưa có thời điểm từng câu, bấm câu sẽ không nhảy được.</p>}
    </div>
  );
}

/** Speaker with 0–2 waves for the volume (0 = crossed out). */
function VolumeIcon({ level }) {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" />
      {level === 0 ? <path d="m16 9 6 6m0-6-6 6" /> : <>
        <path d="M15.5 8.5a5 5 0 0 1 0 7" />
        {level > 0.5 && <path d="M18.5 5.5a9 9 0 0 1 0 13" />}
      </>}
    </svg>
  );
}

/** One boundary of a line in the time editor: ⇤/⇥ = the audio's current position, −/+ = 0.1 s, or type seconds. */
function TimeBox({ label, value, now, onSet, end = false }) {
  return (
    <span className="tbox">
      <button type="button" className="tbtn" onClick={() => onSet(now)} title={`${label} câu = vị trí đang phát (${sec2(now)} s)`}>
        {end ? `${label} ⇥` : `⇤ ${label}`}
      </button>
      <button type="button" className="tbtn" onClick={() => onSet(value - NUDGE)} aria-label={`${label} sớm hơn 0,1 s`}>−</button>
      {/* Typed seconds apply on Enter / leaving the box (applying each keystroke would fight the typing) */}
      <input key={value} type="number" step="0.01" min="0" defaultValue={sec2(value)} aria-label={`${label} (giây)`}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
        onBlur={(e) => { const v = Number(e.target.value); if (e.target.value !== '' && Number.isFinite(v) && v !== value) onSet(v); else e.target.value = sec2(value); }} />
      <button type="button" className="tbtn" onClick={() => onSet(value + NUDGE)} aria-label={`${label} muộn hơn 0,1 s`}>+</button>
    </span>
  );
}
