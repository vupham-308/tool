import { useEffect, useMemo, useRef, useState } from 'react';
import { readAuth } from '../shared/auth.js';
import { Furi, kana, plain } from './furigana.jsx';
import { cardOf } from './deck.js';
import { DeckDialog, canSpeak, speak } from './words.jsx';
import Player from './Player.jsx';
import { Answers, EMPTY, History, OxMark } from './exercise.jsx';
import { course, media, mediaJson } from './api.js';
import { saveSpot } from './spot.js';
import LessonEditor from './LessonEditor.jsx';
import { choiceCount, choiceScore } from './answers.js';

// Lesson files: choukai/index.json + choukai/<id>/lesson.json, <track>.mp3, images (made by tools/choukai/prepare.py into
// japanese/data/choukai/). npm run dev: read straight from japanese/data/. Built site: R2 (library/japanese/, uploaded with
// prepare.py --steps upload) through presigned links from the japanese service: signing in is required.
// Answers / scores: api.js (this browser first, then the account). Grading: the server (lesson.json on R2 has no answers
// and no line times: those are in the japanese service's database).
// #26-3 = lesson 26, section 3. The same page also plays the listening exercises of the main textbook (問題 of
// Minna no Nihongo II Honsatsu): course "mondai", files under mondai/, hash #mon-26-1 (tools/mondai/prepare.py).
export const BOOKS = {
  choukai: { course: 'choukai', hash: '', source: 'Choukai Tasuku', tool: 'tools/choukai/prepare.py' },
  mondai: { course: 'mondai', hash: 'mon', source: 'Honsatsu 問題', tool: 'tools/mondai/prepare.py' },
};
const fromHash = (book) => {
  let h = location.hash.slice(1);
  if (book.hash) h = h.startsWith(book.hash + '-') ? h.slice(book.hash.length + 1) : '';
  const [l, s] = h.split('-');
  return { lesson: l || null, section: Number(s) || 1 };
};

export function useUser() {
  const [user, setUser] = useState(() => readAuth()?.user || null);
  useEffect(() => {
    const on = () => setUser(readAuth()?.user || null);
    window.addEventListener('tb-auth', on);
    return () => window.removeEventListener('tb-auth', on);
  }, []);
  return user;
}

export default function Choukai({ book = BOOKS.choukai }) {
  const api = course(book.course);
  const dir = book.course;
  const user = useUser();
  const needSignIn = !import.meta.env.DEV && !user;
  const [index, setIndex] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(() => fromHash(book));
  const [lesson, setLesson] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const on = () => setPick(fromHash(book));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  // Signed in: bring this browser and the account up to date with each other
  useEffect(() => { if (user) api.syncProgress().catch(() => {}); }, [user?.id]);

  useEffect(() => {
    if (needSignIn) return;
    setError('');
    mediaJson(`${dir}/index.json`).then(setIndex)
      .catch(() => setError(import.meta.env.DEV
        ? `Chưa có dữ liệu bài nghe. Chạy ${book.tool} để tạo.`
        : 'Chưa tải được danh sách bài nghe. Thử tải lại trang.'));
  }, [needSignIn]);

  const lessonId = pick.lesson || index?.[0]?.id;
  useEffect(() => { if (lessonId) saveSpot(book.course, `#${book.hash ? book.hash + '-' : ''}${lessonId}-${pick.section}`); }, [lessonId, pick.section]);
  useEffect(() => {
    if (!lessonId || needSignIn || !index) return;
    let live = true;
    setLesson(null);
    (async () => {
      const [data, fixes] = await Promise.all([mediaJson(`${dir}/${lessonId}/lesson.json`), api.loadTiming(lessonId)]);
      const names = [...new Set(data.sections.flatMap((s) => [!s.noAudio && `${s.track}.mp3`, s.image].filter(Boolean)))];
      const urls = await media(names.map((n) => `${dir}/${lessonId}/${n}`));
      const files = Object.fromEntries(names.map((n) => [n, urls[`${dir}/${lessonId}/${n}`]]));
      if (live) setLesson({ ...data, files, fixes });
    })().catch(() => live && setError(`Không mở được bài ${lessonId}.`));
    return () => { live = false; };
  }, [lessonId, needSignIn, index, revision]);

  const go = (l, s) => history.replaceState(null, '', `#${book.hash ? book.hash + '-' : ''}${l}-${s}`) || setPick({ lesson: l, section: s });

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
        {user?.role === 'ADMIN' && lesson && <LessonEditor key={lesson.id} course={dir} lesson={lesson.id}
          onSaved={() => setRevision((n) => n + 1)} />}
        <span className="muted small">{user ? 'Tiến độ được lưu vào tài khoản.' : 'Chưa đăng nhập: tiến độ chỉ lưu trên trình duyệt này.'}</span>
      </nav>
      {lesson ? <ListeningLesson key={lesson.id} lesson={lesson} signedIn={!!user} api={api} source={book.source}
          admin={import.meta.env.DEV || user?.role === 'ADMIN'}
          onFixes={(no, lines) => setLesson((l) => ({ ...l, fixes: { ...l.fixes, [no]: lines } }))} section={pick.section} onSection={(s) => go(lesson.id, s)} />
        : <p className="muted">Đang tải bài…</p>}
    </div>
  );
}

export function ListeningLesson({ lesson, signedIn, api, source, admin, onFixes, section, onSection, showSections = true, showQuestion = true }) {
  const { attempts: loadAttempts, grade, loadLesson, onProgress, saveSection, saveTiming } = api;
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
    if (sec.open || !state.checked || state.result) return;
    let live = true;
    grade(lesson.id, sec, state.picks, false).then((r) => {
      if (!live) return;
      const st = loadLesson(lesson.id)[sec.no];
      if (st?.checked && st.at === state.at)
        saveSection(lesson.id, sec.no, { ...st, result: r.items, ok: r.ok, all: r.all }, { at: st.at, quiet: true });
      setSaved(loadLesson(lesson.id));
    }).catch(() => {});
    return () => { live = false; };
  }, [lesson.id, sec, state.checked, state.at, state.result]);

  const playerRef = useRef(null);
  const playPart = (part) => playerRef.current?.playPart(part);

  return (
    <>
      {showSections && <div className="sections" role="tablist" aria-label="Bài tập">
        {lesson.sections.map((s) => {
          const st = saved[s.no];
          const sc = choiceScore(s, st);
          return (
            <button key={s.no} type="button" role="tab" className="tab" aria-selected={s.no === sec.no}
              data-completed={s.open && st?.completed ? '' : undefined} onClick={() => onSection(s.no)}>
              <b>Bài {s.no} <span className="cd">{s.cd}</span></b>
              <small>{s.open && st?.completed ? 'Đã hoàn thành' : sc ? `Đúng ${sc.ok}/${sc.all}` : st?.checked ? 'Đã kiểm tra' : 'Chưa làm'}</small>
            </button>
          );
        })}
      </div>}

      <div className="layout">
        <Exercise sec={sec} showQuestion={showQuestion} where={`${lesson.title} · bài ${sec.no} (${source})`}
          image={sec.image && lesson.files[sec.image]} state={state} setState={update} onCheck={check}
          grading={grading} gradeError={gradeError} playPart={playPart}
          onToggleComplete={sec.open ? () => update((st) => ({ ...st, completed: !st.completed })) : undefined}
          history={!sec.open && signedIn && <History load={loadAttempts} lessonId={lesson.id} no={sec.no} version={historyVersion}
            choiceTotal={choiceCount(sec)} />} />
        <section className="panel listen" aria-label="Nghe và script">
          {sec.noAudio && <p className="muted">Bộ file nghe đang có thiếu track {sec.cd}, bài này chỉ xem được script.</p>}
          <Player ref={playerRef} key={sec.track} src={sec.noAudio ? undefined : lesson.files[`${sec.track}.mp3`]}
            script={script}
            onSaveTiming={admin && !sec.noAudio ? async (lines) => { await saveTiming(lesson.id, sec.no, lines); onFixes(sec.no, lines); } : null}
            words={lesson.words} where={`${lesson.title} · bài ${sec.no} (${source})`} />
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

/** Nghe hiểu: the đề (question, picture, legends, vocabulary) in one panel, the items in another. */
function Exercise({ sec, showQuestion = true, where, image, state, setState, onCheck, grading, gradeError, playPart, history, onToggleComplete }) {
  const [adding, setAdding] = useState(null);   // flashcards about to be saved (the "Thêm vào flashcard" dialog)
  // The same button again closes the popup
  const open = (e, cards) => { const el = e.currentTarget; setAdding((a) => (a?.el === el ? null : { el, cards })); };
  // Reading without the bracketed context: 燃えない（ごみ） -> もえない
  const vocabCard = (v) => cardOf({ lemma: plain(v.jp), r: kana(v.jp).replace(/[（(][^）)]*[）)]/g, '').trim(), vi: v.vi }, '', where);

  return (
    <>
    {(showQuestion || image || sec.passage || sec.vocab?.length || sec.legends?.length || sec.fields.some((f) => f.legend)) ? <section className="panel stem ex" aria-label="Đề bài">
      {showQuestion && <h2 className="q"><span className="qno">{sec.no}.</span> <Furi text={sec.question} /></h2>}

      {image && <img className="ex-img" src={image} alt={`Hình bài ${sec.no} trong sách`} />}

      {[...sec.fields.filter((f) => f.legend), ...(sec.legends || [])].map((f, fi) => (
        <ol key={fi} className="legend">
          {f.legend.map((t, k) => <li key={k}><b><OxMark o={f.options[k]} /></b> <Furi text={t} /></li>)}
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
    </section> : null}

    <section className="panel answers ex" aria-label="Ví dụ và câu hỏi">
      <Answers sec={sec} state={state} setState={setState} onCheck={onCheck} grading={grading} gradeError={gradeError}
        playPart={playPart} history={history} onToggleComplete={onToggleComplete} />
    </section>
    </>
  );
}
