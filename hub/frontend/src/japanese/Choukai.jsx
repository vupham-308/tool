import { useEffect, useMemo, useRef, useState } from 'react';
import { readAuth } from '../shared/auth.js';
import { Furi, kana, plain } from './furigana.jsx';
import { cardOf } from './deck.js';
import { DeckDialog, canSpeak, speak } from './words.jsx';
import Player from './Player.jsx';
import { filled as isFilled, graded, isText, shown } from './answers.js';
import { attempts as loadAttempts, grade, loadLesson, loadTiming, media, mediaJson, onProgress, saveSection, saveTiming, syncProgress } from './api.js';

// Lesson files: choukai/index.json + choukai/<id>/lesson.json, <track>.mp3, images (made by tools/choukai/prepare.py into
// japanese/data/choukai/). npm run dev: read straight from japanese/data/. Built site: R2 (library/japanese/, uploaded with
// prepare.py --steps upload) through presigned links from the japanese service: signing in is required.
// Answers / scores: api.js (this browser first, then the account). Grading: the server (lesson.json on R2 has no answers
// and no line times: those are in the japanese service's database).
const EMPTY = { picks: {}, checked: false };

// #26-3 = lesson 26, section 3
const fromHash = () => {
  const [l, s] = location.hash.slice(1).split('-');
  return { lesson: l || null, section: Number(s) || 1 };
};

function useUser() {
  const [user, setUser] = useState(() => readAuth()?.user || null);
  useEffect(() => {
    const on = () => setUser(readAuth()?.user || null);
    window.addEventListener('tb-auth', on);
    return () => window.removeEventListener('tb-auth', on);
  }, []);
  return user;
}

export default function Choukai() {
  const user = useUser();
  const needSignIn = !import.meta.env.DEV && !user;
  const [index, setIndex] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(fromHash);
  const [lesson, setLesson] = useState(null);

  useEffect(() => {
    const on = () => setPick(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Signed in: bring this browser and the account up to date with each other
  useEffect(() => { if (user) syncProgress().catch(() => {}); }, [user?.id]);

  useEffect(() => {
    if (needSignIn) return;
    setError('');
    mediaJson('choukai/index.json').then(setIndex)
      .catch(() => setError(import.meta.env.DEV
        ? 'Chưa có dữ liệu bài nghe. Chạy tools/choukai/prepare.py để tạo.'
        : 'Chưa tải được danh sách bài nghe. Thử tải lại trang.'));
  }, [needSignIn]);

  const lessonId = pick.lesson || index?.[0]?.id;
  useEffect(() => {
    if (!lessonId || needSignIn || !index) return;
    let live = true;
    setLesson(null);
    (async () => {
      const [data, fixes] = await Promise.all([mediaJson(`choukai/${lessonId}/lesson.json`), loadTiming(lessonId)]);
      const names = [...new Set(data.sections.flatMap((s) => [!s.noAudio && `${s.track}.mp3`, s.image].filter(Boolean)))];
      const urls = await media(names.map((n) => `choukai/${lessonId}/${n}`));
      const files = Object.fromEntries(names.map((n) => [n, urls[`choukai/${lessonId}/${n}`]]));
      if (live) setLesson({ ...data, files, fixes });
    })().catch(() => live && setError(`Không mở được bài ${lessonId}.`));
    return () => { live = false; };
  }, [lessonId, needSignIn, index]);

  const go = (l, s) => history.replaceState(null, '', `#${l}-${s}`) || setPick({ lesson: l, section: s });

  if (needSignIn) {
    return <p className="note">Đăng nhập (nút ở góc trên bên phải) để nghe bài và lưu tiến độ học vào tài khoản.</p>;
  }
  if (error) return <p className="note bad">{error}</p>;
  if (!index) return <p className="muted">Đang tải…</p>;
  const at = index.findIndex((l) => l.id === lessonId);

  return (
    <div className="ck">
      <nav className="lessons" aria-label="Bài">
        <div className="lesson-pick">
          <button type="button" className="lesson-step" aria-label="Bài trước" disabled={at <= 0}
            onClick={() => go(index[at - 1].id, 1)}>‹</button>
          <select className="lesson-select" aria-label="Chọn bài" value={lessonId} onChange={(e) => go(e.target.value, 1)}>
            {index.map((l) => <option key={l.id} value={l.id}>Bài {l.id}　{l.title}</option>)}
          </select>
          <button type="button" className="lesson-step" aria-label="Bài sau" disabled={at >= index.length - 1}
            onClick={() => go(index[at + 1].id, 1)}>›</button>
        </div>
        <span className="muted small">{user ? 'Tiến độ được lưu vào tài khoản.' : 'Chưa đăng nhập: tiến độ chỉ lưu trên trình duyệt này.'}</span>
      </nav>
      {lesson ? <Lesson key={lesson.id} lesson={lesson} signedIn={!!user}
          admin={import.meta.env.DEV || user?.role === 'ADMIN'}
          onFixes={(no, lines) => setLesson((l) => ({ ...l, fixes: { ...l.fixes, [no]: lines } }))} section={pick.section} onSection={(s) => go(lesson.id, s)} />
        : <p className="muted">Đang tải bài…</p>}
    </div>
  );
}

function Lesson({ lesson, signedIn, admin, onFixes, section, onSection }) {
  const sec = lesson.sections.find((s) => s.no === section) || lesson.sections[0];
  const fix = lesson.fixes?.[sec.no];
  const script = useMemo(() => withFixes(sec.script, fix), [sec, fix]);
  const [saved, setSaved] = useState(() => loadLesson(lesson.id));
  useEffect(() => onProgress(() => setSaved(loadLesson(lesson.id))), [lesson.id]);

  const state = saved[sec.no] || EMPTY;
  const update = (fn) => {
    saveSection(lesson.id, sec.no, fn(loadLesson(lesson.id)[sec.no] || EMPTY));
    setSaved(loadLesson(lesson.id));
  };

  const [historyVersion, setHistoryVersion] = useState(0);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState('');
  // "Kiểm tra": graded by the server, which also adds it to the history. result = the marks of every field.
  const check = async () => {
    setGrading(true);
    setGradeError('');
    try {
      const r = await grade(lesson.id, sec, state.picks, true);
      update((st) => ({ ...st, checked: true, ok: r.ok, all: r.all, result: r.items }));
      setHistoryVersion((v) => v + 1);
    } catch (e) {
      setGradeError(e.message || 'Không chấm được, thử lại.');
    } finally {
      setGrading(false);
    }
  };
  // Checked on another device (the account keeps answers and score, not the marks): ask for the marks again
  useEffect(() => {
    if (!state.checked || state.result) return;
    let live = true;
    grade(lesson.id, sec, state.picks, false).then((r) => {
      if (!live) return;
      const st = loadLesson(lesson.id)[sec.no];
      if (st?.checked) saveSection(lesson.id, sec.no, { ...st, result: r.items }, { at: st.at, quiet: true });
      setSaved(loadLesson(lesson.id));
    }).catch(() => {});
    return () => { live = false; };
  }, [lesson.id, sec, state.checked, state.result]);

  const playerRef = useRef(null);
  const playPart = (part) => playerRef.current?.playPart(part);

  return (
    <>
      <div className="sections" role="tablist" aria-label="Bài tập">
        {lesson.sections.map((s) => {
          const st = saved[s.no];
          const sc = st?.checked && st.all != null ? st : null;
          return (
            <button key={s.no} type="button" role="tab" className="tab" aria-selected={s.no === sec.no} onClick={() => onSection(s.no)}>
              <b>Bài {s.no} <span className="cd">{s.cd}</span></b>
              <small>{sc ? `Đúng ${sc.ok}/${sc.all}` : 'Chưa làm'}</small>
            </button>
          );
        })}
      </div>

      <div className="layout">
        <Exercise sec={sec} where={`${lesson.title} · bài ${sec.no} (Choukai Tasuku)`}
          image={sec.image && lesson.files[sec.image]} state={state} setState={update} onCheck={check}
          grading={grading} gradeError={gradeError} playPart={playPart}
          history={signedIn && <History lessonId={lesson.id} no={sec.no} version={historyVersion} />} />
        <section className="panel listen" aria-label="Nghe và script">
          {sec.noAudio && <p className="muted">Bộ file nghe đang có thiếu track {sec.cd}, bài này chỉ xem được script.</p>}
          <Player ref={playerRef} key={sec.track} src={sec.noAudio ? undefined : lesson.files[`${sec.track}.mp3`]}
            script={script}
            onSaveTiming={admin && !sec.noAudio ? async (lines) => { await saveTiming(lesson.id, sec.no, lines); onFixes(sec.no, lines); } : null}
            words={lesson.words} where={`${lesson.title} · bài ${sec.no} (Choukai Tasuku)`} />
        </section>
      </div>
    </>
  );
}

/** The script with its line times (fix: { <line index>: [start, end] } from the service; lesson.json on R2 has none). */
function withFixes(script, fix) {
  if (!fix || !Object.keys(fix).length) return script;
  return script.map((l, i) => (fix[i] ? { ...l, start: fix[i][0], end: fix[i][1] } : l));
}

const when = (iso) => new Date(iso).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** The latest checks of this exercise (from the account). */
function History({ lessonId, no, version }) {
  const [list, setList] = useState([]);
  useEffect(() => {
    let live = true;
    loadAttempts(lessonId, no).then((l) => live && setList(l)).catch(() => {});
    return () => { live = false; };
  }, [lessonId, no, version]);
  if (!list.length) return null;
  return (
    <div className="history">
      <span className="muted small">Các lần kiểm tra</span>
      <ol>
        {list.slice(0, 8).map((a) => (
          <li key={a.id} className={a.ok === a.all ? 'good' : ''} title={when(a.createdAt)}>
            <b>{a.ok}/{a.all}</b> <time dateTime={a.createdAt}>{when(a.createdAt)}</time>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Exercise({ sec, where, image, state, setState, onCheck, grading, gradeError, playPart, history }) {
  const { picks, checked, result } = state;
  const [adding, setAdding] = useState(null);   // flashcards about to be saved (the "Thêm vào flashcard" dialog)
  // The same button again closes the popup
  const open = (e, cards) => { const el = e.currentTarget; setAdding((a) => (a?.el === el ? null : { el, cards })); };
  // Reading without the bracketed context: 燃えない（ごみ） -> もえない
  const vocabCard = (v) => cardOf({ lemma: plain(v.jp), r: kana(v.jp).replace(/[（(][^）)]*[）)]/g, '').trim(), vi: v.vi }, '', where);
  const started = checked || Object.values(picks).some((p) => Object.values(p || {}).some((x) => x != null && x !== ''));
  const redo = () => setState(() => ({ picks: {}, checked: false }));
  const choose = (i, f, v) => setState((st) => (st.checked ? st : { ...st, picks: { ...st.picks, [i]: { ...st.picks[i], [f]: v } } }));
  const filled = isFilled(sec, picks);

  return (
    <>
    <section className="panel stem ex" aria-label="Đề bài">
      <h2 className="q"><span className="qno">{sec.no}.</span> <Furi text={sec.question} /></h2>

      {image && <img className="ex-img" src={image} alt={`Hình bài ${sec.no} trong sách`} />}

      {[...sec.fields.filter((f) => f.legend), ...(sec.legends || [])].map((f, fi) => (
        <ol key={fi} className="legend">
          {f.legend.map((t, k) => <li key={k}><b>{f.options[k]}</b> <Furi text={t} /></li>)}
        </ol>
      ))}

      {sec.passage && <div className="passage"><Furi text={sec.passage} /></div>}

      {sec.vocab?.length > 0 && (
        <details className="vocab">
          <summary>Từ mới ({sec.vocab.length})</summary>
          <dl>
            {sec.vocab.map((v, k) => (
              <div key={k}>
                <dt><Furi text={v.jp} /></dt><dd>{v.vi}</dd>
                {canSpeak() && (
                  <button type="button" className="vadd vsay" title="Đọc" aria-label={`Đọc ${plain(v.jp)}`}
                    onClick={() => speak(kana(v.jp))}>
                    <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor"
                      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                    </svg>
                  </button>
                )}
                <button type="button" className="vadd" title="Thêm vào flashcard" aria-label={`Thêm ${plain(v.jp)} vào flashcard`}
                  onClick={(e) => open(e, [vocabCard(v)])}>+</button>
              </div>
            ))}
          </dl>
          {sec.vocab.length > 1 && (
            <div className="vocab-foot">
              <button type="button" className="btn small ghost" onClick={(e) => open(e, sec.vocab.map(vocabCard))}>
                + Thêm cả {sec.vocab.length} từ vào flashcard
              </button>
            </div>
          )}
        </details>
      )}
      {adding && <DeckDialog cards={adding.cards} anchor={adding.el} onClose={() => setAdding(null)} />}
    </section>

    <section className="panel answers ex" aria-label="Ví dụ và câu hỏi">
      <ol className="items">
        {sec.items.map((it, i) => (
          <Item key={i} it={it} fields={it.fields ?? sec.fields} pick={it.example ? it.answer : (picks[i] || {})}
            marks={it.example ? null : result?.[i]} checked={checked || it.example}
            onPick={(f, v) => choose(i, f, v)} onListen={() => playPart(it.listen ?? it.part)} />
        ))}
      </ol>

      <div className="actions">
        {!checked ? (
          <>
            <button type="button" className="btn" disabled={!filled || grading} onClick={onCheck}>{grading ? 'Đang chấm…' : 'Kiểm tra'}</button>
            {started && <button type="button" className="btn ghost" disabled={grading} onClick={redo}>Làm lại bài</button>}
            {!filled && <span className="muted small">Trả lời đủ các câu để kiểm tra.</span>}
            {gradeError && <span className="small bad-text" role="alert">{gradeError}</span>}
          </>
        ) : (
          <>
            {state.all != null && <span className={'score ' + (state.ok === state.all ? 'good' : '')}>Đúng {state.ok}/{state.all}</span>}
            <button type="button" className="btn ghost" onClick={redo}>Làm lại bài</button>
          </>
        )}
      </div>
      {history}
    </section>
    </>
  );
}

/**
 * One item. Examples show their answer (in lesson.json). Graded items, once checked, use marks from the grading:
 * one { right, answer } per field (null = not graded; missing while the marks are being fetched).
 */
function Item({ it, fields, pick, marks, checked, onPick, onListen }) {
  // A field whose options are the item's own a/b choices shows the choice text on the buttons
  const itemChoices = (f) => !isText(f) && !f.choices && it.choices && f.options.length === it.choices.length
    && f.options.every((o, k) => it.choices[k].startsWith(o + '.'));
  const choiceText = (f) => f.choices || (itemChoices(f) && it.choices);
  const key = (f) => (it.example ? it.answer[f] : marks?.[f]?.answer);   // the right option / the book's text
  const status = (f, v) => {
    if (!checked || (!it.example && !marks)) return pick[f] === v ? 'on' : '';
    if (v === key(f)) return pick[f] === v ? 'on right' : 'right';
    return pick[f] === v ? 'on wrong' : '';
  };
  const allRight = !it.example && checked && marks && marks.every((m) => m == null || m.right);

  return (
    <li className={'item' + (it.example ? ' example' : '')}>
      <div className="item-head">
        <span className="part">{it.part}</span>
        {it.prompt && <span className="prompt"><Furi text={it.prompt} /></span>}
        {checked && !it.example && marks && <span className={'mark ' + (allRight ? 'right' : 'wrong')}>{allRight ? 'Đúng' : 'Sai'}</span>}
        <button type="button" className="listen-btn" onClick={onListen} title="Nghe đoạn này" aria-label={`Nghe đoạn ${it.part}`}>
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 6h2.5L9 3v10L5.5 10H3z" fill="currentColor"/><path d="M11 5.5q1.5 2.5 0 5M12.8 3.8q3 4.2 0 8.4" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
        </button>
      </div>
      {fields.map((f, fi) => {
        const label = (fields.length > 1 || it.fields) && f.label && <span className="flabel"><Furi text={f.label} /></span>;
        if (isText(f)) {
          if (it.example) return <div key={fi} className="field">{label}<span className="typed"><Furi text={shown(it.answer[fi])} /></span></div>;
          const m = marks?.[fi];
          const isGraded = graded(it)[fi];
          return (
            <div key={fi} className="field">
              {label}
              <input type="text" lang="ja" className={'answer' + (checked && m ? (m.right ? ' right' : ' wrong') : '')}
                value={pick[fi] ?? ''} disabled={checked} placeholder={isGraded ? 'Gõ câu trả lời' : '(không cần)'}
                onChange={(e) => onPick(fi, e.target.value)} />
              {checked && m && !m.right && <span className="key">Đáp án: <Furi text={m.answer} /></span>}
            </div>
          );
        }
        return (
          <div key={fi} className={'field' + (itemChoices(f) ? ' text' : '')}>
            {label}
            <div className="opts" role="group">
              {f.options.map((o, k) => (
                <button key={o} type="button" className={'opt ' + status(fi, o)} disabled={checked}
                  aria-pressed={pick[fi] === o} onClick={() => onPick(fi, o)}>
                  {choiceText(f) ? <Furi text={choiceText(f)[k]} /> : o}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </li>
  );
}
