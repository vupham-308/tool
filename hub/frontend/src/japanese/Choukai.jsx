import { useEffect, useRef, useState } from 'react';
import { Furi } from './furigana.jsx';
import Player from './Player.jsx';

// Lesson files: japanese/data/choukai/index.json + <id>/lesson.json, <track>.mp3, images (made by tools/choukai/prepare.py).
const DATA = 'data/choukai/';
const SAVE = (id) => `jp-choukai-${id}`;

const load = (key, fallback) => { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } };
const store = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch { /* storage blocked */ } };

// #26-3 = lesson 26, section 3
const fromHash = () => {
  const [l, s] = location.hash.slice(1).split('-');
  return { lesson: l || null, section: Number(s) || 1 };
};

export default function Choukai() {
  const [index, setIndex] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(fromHash);
  const [lesson, setLesson] = useState(null);

  useEffect(() => {
    fetch(DATA + 'index.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setIndex)
      .catch(() => setError('Chưa có dữ liệu bài nghe. Chạy tools/choukai/prepare.py để tạo.'));
    const on = () => setPick(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  const lessonId = pick.lesson || index?.[0]?.id;
  useEffect(() => {
    if (!lessonId) return;
    setLesson(null);
    fetch(`${DATA}${lessonId}/lesson.json`).then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then(setLesson)
      .catch(() => setError(`Không mở được bài ${lessonId}.`));
  }, [lessonId]);

  const go = (l, s) => history.replaceState(null, '', `#${l}-${s}`) || setPick({ lesson: l, section: s });

  if (error) return <p className="note bad">{error}</p>;
  if (!index) return <p className="muted">Đang tải…</p>;

  return (
    <div className="ck">
      <nav className="lessons" aria-label="Bài">
        {index.map((l) => (
          <button key={l.id} type="button" className="chip-btn" aria-pressed={l.id === lessonId} onClick={() => go(l.id, 1)}>
            Bài {l.id}
          </button>
        ))}
        <span className="muted small">Các bài khác sẽ thêm sau.</span>
      </nav>
      {lesson ? <Lesson key={lesson.id} lesson={lesson} section={pick.section} onSection={(s) => go(lesson.id, s)} />
        : <p className="muted">Đang tải bài…</p>}
    </div>
  );
}

function Lesson({ lesson, section, onSection }) {
  const sec = lesson.sections.find((s) => s.no === section) || lesson.sections[0];
  const [saved, setSaved] = useState(() => load(SAVE(lesson.id), {}));
  useEffect(() => store(SAVE(lesson.id), saved), [lesson.id, saved]);

  const state = saved[sec.no] || { picks: {}, checked: false };
  const setState = (fn) => setSaved((all) => ({ ...all, [sec.no]: fn(all[sec.no] || { picks: {}, checked: false }) }));

  const playerRef = useRef(null);
  const playPart = (part) => playerRef.current?.playPart(part);

  const score = (s, st) => {
    let ok = 0, all = 0;
    s.items.forEach((it, i) => {
      if (it.example) return;
      it.answer.forEach((a, f) => { all++; if (st?.picks?.[i]?.[f] === a) ok++; });
    });
    return { ok, all };
  };

  return (
    <>
      <div className="sections" role="tablist" aria-label="Bài tập">
        {lesson.sections.map((s) => {
          const st = saved[s.no];
          const sc = st?.checked ? score(s, st) : null;
          return (
            <button key={s.no} type="button" role="tab" className="tab" aria-selected={s.no === sec.no} onClick={() => onSection(s.no)}>
              <b>Bài {s.no} <span className="cd">{s.cd}</span></b>
              <small>{sc ? `Đúng ${sc.ok}/${sc.all}` : 'Chưa làm'}</small>
            </button>
          );
        })}
      </div>

      <div className="layout">
        <section className="panel exercise" aria-label="Bài tập">
          <Exercise lessonId={lesson.id} sec={sec} state={state} setState={setState} score={score(sec, state)} playPart={playPart} />
        </section>
        <section className="panel listen" aria-label="Nghe và script">
          <Player ref={playerRef} key={sec.track} src={`${DATA}${lesson.id}/${sec.track}.mp3`} script={sec.script} />
        </section>
      </div>
    </>
  );
}

function Exercise({ lessonId, sec, state, setState, score, playPart }) {
  const { picks, checked } = state;
  const choose = (i, f, v) => setState((st) => (st.checked ? st : { ...st, picks: { ...st.picks, [i]: { ...st.picks[i], [f]: v } } }));
  const filled = sec.items.every((it, i) => it.example || it.answer.every((_, f) => picks[i]?.[f] != null));

  return (
    <div className="ex">
      <h2 className="q"><span className="qno">{sec.no}.</span> <Furi text={sec.question} /></h2>

      {sec.image && <img className="ex-img" src={`${DATA}${lessonId}/${sec.image}`} alt={`Hình bài ${sec.no} trong sách`} />}

      {sec.fields.some((f) => f.legend) && (
        <ol className="legend">
          {sec.fields.filter((f) => f.legend).flatMap((f) => f.legend.map((t, k) => (
            <li key={k}><b>{f.options[k]}</b> <Furi text={t} /></li>
          )))}
        </ol>
      )}

      {sec.vocab?.length > 0 && (
        <details className="vocab">
          <summary>Từ mới ({sec.vocab.length})</summary>
          <dl>{sec.vocab.map((v, k) => <div key={k}><dt><Furi text={v.jp} /></dt><dd>{v.vi}</dd></div>)}</dl>
        </details>
      )}

      <ol className="items">
        {sec.items.map((it, i) => (
          <Item key={i} it={it} i={i} fields={sec.fields} pick={it.example ? it.answer : (picks[i] || {})}
            checked={checked || it.example} onPick={(f, v) => choose(i, f, v)} onListen={() => playPart(it.part)} />
        ))}
      </ol>

      <div className="actions">
        {!checked ? (
          <>
            <button type="button" className="btn" disabled={!filled} onClick={() => setState((st) => ({ ...st, checked: true }))}>Kiểm tra</button>
            {!filled && <span className="muted small">Chọn đủ các câu để kiểm tra.</span>}
          </>
        ) : (
          <>
            <span className={'score ' + (score.ok === score.all ? 'good' : '')}>Đúng {score.ok}/{score.all}</span>
            <button type="button" className="btn ghost" onClick={() => setState(() => ({ picks: {}, checked: false }))}>Làm lại</button>
          </>
        )}
      </div>
    </div>
  );
}

function Item({ it, i, fields, pick, checked, onPick, onListen }) {
  // A field whose options are the item's own a/b choices shows the choice text on the buttons
  const textChoices = (f) => it.choices && f.options.length === it.choices.length && f.options.every((o, k) => it.choices[k].startsWith(o + '.'));
  const status = (f, v) => {
    if (!checked) return pick[f] === v ? 'on' : '';
    if (v === it.answer[f]) return pick[f] === v ? 'on right' : 'right';
    return pick[f] === v ? 'on wrong' : '';
  };
  const allRight = !it.example && checked && it.answer.every((a, f) => pick[f] === a);

  return (
    <li className={'item' + (it.example ? ' example' : '')}>
      <div className="item-head">
        <span className="part">{it.part}</span>
        {it.prompt && <span className="prompt"><Furi text={it.prompt} /></span>}
        {checked && !it.example && <span className={'mark ' + (allRight ? 'right' : 'wrong')}>{allRight ? 'Đúng' : 'Sai'}</span>}
        <button type="button" className="listen-btn" onClick={onListen} title="Nghe đoạn này" aria-label={`Nghe đoạn ${it.part}`}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h2.5L9 3v10L5.5 10H3z" fill="currentColor"/><path d="M11 5.5q1.5 2.5 0 5M12.8 3.8q3 4.2 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
          Nghe
        </button>
      </div>
      {fields.map((f, fi) => (
        <div key={fi} className={'field' + (textChoices(f) ? ' text' : '')}>
          {fields.length > 1 && <span className="flabel"><Furi text={f.label} /></span>}
          <div className="opts" role="group">
            {f.options.map((o, k) => (
              <button key={o} type="button" className={'opt ' + status(fi, o)} disabled={checked}
                aria-pressed={pick[fi] === o} onClick={() => onPick(fi, o)}>
                {textChoices(f) ? <Furi text={it.choices[k]} /> : o}
              </button>
            ))}
          </div>
        </div>
      ))}
    </li>
  );
}
