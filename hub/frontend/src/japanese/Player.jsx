import { useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Furi } from './furigana.jsx';

const RATES = [0.75, 0.9, 1, 1.25];
const MODES = [
  { id: 'hide', name: 'Ẩn' },
  { id: 'plain', name: 'Chữ' },
  { id: 'furi', name: 'Furigana' },
];
const PREF = 'jp-choukai-player';
const loadPref = () => { try { return JSON.parse(localStorage.getItem(PREF)) || {}; } catch { return {}; } };

const fmt = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/** Audio of one track + its script; the line being spoken is highlighted and kept in view. */
export default function Player({ ref, src, script }) {
  const audio = useRef(null);
  const box = useRef(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [pref, setPref] = useState(() => ({ rate: 1, mode: 'hide', loop: false, ...loadPref() }));
  const stopAt = useRef(null); // "Nghe đoạn này": pause at the end of that part
  const loopLine = useRef(null); // index of the line "Lặp câu" repeats
  const timed = script.length > 0 && script.every((l) => typeof l.start === 'number');

  useEffect(() => { try { localStorage.setItem(PREF, JSON.stringify(pref)); } catch { /* ignore */ } }, [pref]);
  useEffect(() => { if (audio.current) audio.current.playbackRate = pref.rate; }, [pref.rate]);

  let active = -1;
  if (timed) for (let i = 0; i < script.length; i++) if (script[i].start <= t + 0.05) active = i;

  // Smooth time while playing (timeupdate fires only ~4 times a second)
  useEffect(() => {
    if (!playing) return;
    let id;
    const tick = () => {
      const a = audio.current;
      if (!a) return;
      const now = a.currentTime;
      if (stopAt.current != null && now >= stopAt.current) {
        a.pause();
        stopAt.current = null;
      } else if (pref.loop && timed) {
        // Repeat one line: the one picked, else the one playing when "Lặp câu" was turned on
        if (loopLine.current == null) loopLine.current = Math.max(0, script.findLastIndex((l) => l.start <= now + 0.05));
        const l = script[loopLine.current];
        if (now >= l.end || now < l.start - 0.3) a.currentTime = l.start;
      }
      setT(a.currentTime);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [playing, pref.loop, script, timed]);

  const seek = useCallback((sec, play = true) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = Math.max(0, sec);
    setT(a.currentTime);
    if (play) a.play().catch(() => {});
  }, []);

  const playLine = (i) => {
    if (!script[i]) return;
    stopAt.current = null;
    loopLine.current = i;
    seek(script[i].start);
  };

  useImperativeHandle(ref, () => ({
    playPart(part) {
      const idx = script.map((l, i) => (l.part === part ? i : -1)).filter((i) => i >= 0);
      if (!idx.length || !timed) return;
      loopLine.current = null;
      stopAt.current = script[idx[idx.length - 1]].end;
      seek(script[idx[0]].start);
      box.current?.closest('.listen')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    },
  }), [script, timed, seek]);

  const toggle = () => {
    const a = audio.current;
    if (!a) return;
    if (a.paused) { stopAt.current = null; a.play().catch(() => {}); } else a.pause();
  };
  const step = (d) => playLine(Math.min(script.length - 1, Math.max(0, (active < 0 ? 0 : active) + d)));

  // Keep the spoken line in view inside the script box (not the whole page)
  useEffect(() => {
    if (active < 0 || !box.current) return;
    const el = box.current.querySelector(`[data-i="${active}"]`);
    if (!el) return;
    const b = box.current;
    const top = el.offsetTop - b.offsetTop;
    if (top < b.scrollTop + 40 || top + el.offsetHeight > b.scrollTop + b.clientHeight - 40) {
      b.scrollTo({ top: top - b.clientHeight / 3, behavior: 'smooth' });
    }
  }, [active]);

  // Keys: Space play / pause, ← → previous / next line, R repeat the line
  useEffect(() => {
    const on = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = e.target.tagName;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || e.target.isContentEditable) return;
      if (e.key === ' ' && tag !== 'BUTTON') { e.preventDefault(); toggle(); }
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
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration); e.currentTarget.playbackRate = pref.rate; }}
        onPlay={() => setPlaying(true)} onPause={() => { setPlaying(false); setT(audio.current?.currentTime || 0); }}
        onEnded={() => setPlaying(false)} onTimeUpdate={(e) => !playing && setT(e.currentTarget.currentTime)} />

      <div className="controls">
        <button type="button" className="icon" onClick={() => step(-1)} title="Câu trước (←)" aria-label="Câu trước">
          <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 4v12M16 4l-9 6l9 6z" fill="currentColor" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
        </button>
        <button type="button" className="play" onClick={toggle} aria-label={playing ? 'Tạm dừng' : 'Phát'} title="Phát / dừng (Space)">
          {playing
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
        <div className="seg" role="group" aria-label="Tốc độ">
          {RATES.map((r) => (
            <button key={r} type="button" aria-pressed={pref.rate === r} onClick={() => setPref((p) => ({ ...p, rate: r }))}>{r}×</button>
          ))}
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
      </div>

      <div ref={box} className={'script mode-' + pref.mode} aria-live="off">
        {pref.mode === 'hide' && <p className="hint">Script đang ẩn để luyện nghe. Câu đang đọc vẫn sáng lên; bấm <b>Chữ</b> hoặc <b>Furigana</b> để xem.</p>}
        {groups.map((g, gi) => (
          <div key={gi} className="group">
            {g.part && <div className="gpart">{g.part}</div>}
            <div className="glines">
              {g.lines.map((i) => {
                const l = script[i];
                return (
                  <button key={i} type="button" data-i={i} onClick={() => playLine(i)}
                    className={'line' + (i === active ? ' active' : '') + (l.sp ? '' : ' title') + (l.guess ? ' guess' : '')}>
                    {l.sp && <span className={'sp sp-' + l.sp}>{l.sp}</span>}
                    <span className="jt"><Furi text={l.t} ruby={pref.mode === 'furi'} /></span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {!timed && <p className="note small">Bài này chưa có thời điểm từng câu, bấm câu sẽ không nhảy được.</p>}
    </div>
  );
}
