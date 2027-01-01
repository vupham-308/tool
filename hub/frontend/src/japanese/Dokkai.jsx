import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Furi, plain } from './furigana.jsx';
import { cardOf } from './deck.js';
import { DeckDialog, ScriptText, WordCard, canSpeak, speak } from './words.jsx';
import { Answers, EMPTY, History } from './exercise.jsx';
import { useUser } from './Choukai.jsx';
import { course, media, mediaJson } from './api.js';
import { saveSpot } from './spot.js';
import LessonEditor from './LessonEditor.jsx';
import { choiceCount, choiceScore } from './answers.js';
import { SettingsItems } from './StudySettings.jsx';

// Đọc hiểu (Minna no Nihongo II, 初級で読めるトピック25). Files: dokkai/index.json + dokkai/<id>/lesson.json and the
// pictures cut from the book (made by tools/dokkai/prepare.py into japanese/data/dokkai/). Same service as Nghe hiểu:
// R2 through signed links, progress and grading under the course "dokkai" (lesson.json on R2 has no answers).
//
// lesson.json: readings [{ no, kind: 本文 | プラスアルファ, title, passage: [block] }], sections (the questions, same
// shape as Nghe hiểu) with "reading": the reading they belong to. A block is { t, sp?, w? } (a paragraph; sp "――" =
// the interviewer's line), { t, h: true } (a small heading), { t, box: true, label? } (a memo / letter / framed text, line
// breaks kept), { img, side? } (a picture; side = beside the text on wide screens), { t, src: true } (source).
const dk = course('dokkai');
const PREF = 'jp-dokkai-pref';
const readPref = () => { try { return { ruby: true, ...JSON.parse(localStorage.getItem(PREF)) }; } catch { return { ruby: true }; } };

// #doc-26-2 = lesson 26, reading 2
const fromHash = () => {
  const [, l, r] = location.hash.slice(1).split('-');
  return { lesson: l || null, reading: Number(r) || 1 };
};

export default function Dokkai() {
  const user = useUser();
  const needSignIn = !import.meta.env.DEV && !user;
  const [index, setIndex] = useState(null);
  const [error, setError] = useState('');
  const [pick, setPick] = useState(fromHash);
  const [lesson, setLesson] = useState(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const on = () => setPick(fromHash());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  useEffect(() => { if (user) dk.syncProgress().catch(() => {}); }, [user?.id]);

  useEffect(() => {
    if (needSignIn) return;
    setError('');
    mediaJson('dokkai/index.json').then(setIndex)
      .catch(() => setError(import.meta.env.DEV
        ? 'Chưa có dữ liệu bài đọc. Chạy tools/dokkai/prepare.py để tạo.'
        : 'Chưa tải được danh sách bài đọc. Thử tải lại trang.'));
  }, [needSignIn]);

  const lessonId = pick.lesson || index?.[0]?.id;
  useEffect(() => { if (lessonId) saveSpot('dokkai', `#doc-${lessonId}-${pick.reading}`); }, [lessonId, pick.reading]);
  useEffect(() => {
    if (!lessonId || needSignIn || !index) return;
    let live = true;
    setLesson(null);
    (async () => {
      const data = await mediaJson(`dokkai/${lessonId}/lesson.json`);
      const names = [...new Set([...data.readings.flatMap((r) => r.passage.map((b) => b.img)), ...data.sections.map((s) => s.image)]
        .filter(Boolean))];
      const urls = await media(names.map((n) => `dokkai/${lessonId}/${n}`));
      const files = Object.fromEntries(names.map((n) => [n, urls[`dokkai/${lessonId}/${n}`]]));
      if (live) setLesson({ ...data, files });
    })().catch(() => live && setError(`Không mở được bài ${lessonId}.`));
    return () => { live = false; };
  }, [lessonId, needSignIn, index, revision]);

  const go = (l, r) => history.replaceState(null, '', `#doc-${l}-${r}`) || setPick({ lesson: l, reading: r });

  if (needSignIn) {
    return <p className="note">Đăng nhập (nút ở góc trên bên phải) để đọc bài và lưu tiến độ học vào tài khoản.</p>;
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
            {index.map((l) => <option key={l.id} value={l.id}>Bài {l.id}　{plain(l.readings[0] || l.title)}</option>)}
          </select>
          <button type="button" className="lesson-step" aria-label="Bài sau" disabled={at >= index.length - 1}
            onClick={() => go(index[at + 1].id, 1)}>›</button>
        </div>
        {user?.role === 'ADMIN' && lesson && <LessonEditor key={lesson.id} course="dokkai" lesson={lesson.id}
          onSaved={() => setRevision((n) => n + 1)} />}
        <span className="muted small">{user ? 'Tiến độ được lưu vào tài khoản.' : 'Chưa đăng nhập: tiến độ chỉ lưu trên trình duyệt này.'}</span>
      </nav>
      {lesson ? <Lesson key={lesson.id} lesson={lesson} signedIn={!!user} reading={pick.reading} onReading={(r) => go(lesson.id, r)} />
        : <p className="muted">Đang tải bài…</p>}
    </div>
  );
}

function Lesson({ lesson, signedIn, reading: readingNo, onReading }) {
  const reading = lesson.readings.find((r) => r.no === readingNo) || lesson.readings[0];
  const sections = useMemo(() => lesson.sections.filter((s) => s.reading === reading.no), [lesson, reading]);
  const where = `${lesson.title} · ${reading.kind} (Đọc hiểu)`;
  const [saved, setSaved] = useState(() => dk.loadLesson(lesson.id));
  useEffect(() => dk.onProgress(() => setSaved(dk.loadLesson(lesson.id))), [lesson.id]);
  const [pref, setPref] = useState(readPref);
  const setRuby = (ruby) => { const p = { ...pref, ruby }; setPref(p); try { localStorage.setItem(PREF, JSON.stringify(p)); } catch { /* ignore */ } };

  // Every underlined word of this reading (text and questions), in order: the vocabulary list
  const vocab = useMemo(() => {
    const seen = new Map();
    const add = (marks, text) => (marks || []).forEach((m) => {
      if (!seen.has(m[2]) && lesson.words?.[m[2]]) seen.set(m[2], { lemma: m[2], ...lesson.words[m[2]], sentence: plain(text) });
    });
    reading.passage.forEach((b) => add(b.w, b.t));
    sections.forEach((s) => s.items.forEach((it) => add(it.w, it.prompt)));
    return [...seen.values()];
  }, [lesson, reading, sections]);

  // Picked words (the "Chọn từ" mode and the ticks of the list), saved to flashcards together
  const [selecting, setSelecting] = useState(false);
  const [chosen, setChosen] = useState(() => new Set());
  const toggle = useCallback((lemma) => setChosen((c) => {
    const n = new Set(c);
    if (n.has(lemma)) n.delete(lemma); else n.add(lemma);
    return n;
  }), []);
  const [adding, setAdding] = useState(null);   // { el, cards }: the "Thêm vào flashcard" popup
  const cardsOf = (lemmas) => vocab.filter((v) => lemmas.has(v.lemma)).map((v) => cardOf(v, v.sentence, where));
  const addChosen = (e) => { const el = e.currentTarget; setAdding((a) => (a?.el === el ? null : { el, cards: cardsOf(chosen) })); };
  useEffect(() => { setChosen(new Set()); setSelecting(false); }, [reading.no]);

  const summary = (r) => {
    const secs = lesson.sections.filter((s) => s.reading === r.no && !s.open);
    const done = secs.filter((s) => saved[s.no]?.checked);
    if (!secs.length) return 'Đọc';
    if (!done.length) return 'Chưa làm';
    const scores = done.map((s) => choiceScore(s, saved[s.no])).filter(Boolean);
    const ok = scores.reduce((n, st) => n + st.ok, 0), all = scores.reduce((n, st) => n + st.all, 0);
    const summary = all ? `Đúng ${ok}/${all}` : 'Đã kiểm tra';
    return done.length < secs.length ? `${summary} · còn ${secs.length - done.length} phần` : summary;
  };

  return (
    <>
      <div className="sections dk-tabs" role="tablist" aria-label="Bài đọc">
        {lesson.readings.map((r) => (
          <button key={r.no} type="button" role="tab" className="tab" aria-selected={r.no === reading.no} onClick={() => onReading(r.no)}>
            <b><span className="cd">{r.kind}</span> <span lang="ja"><Furi text={r.title} ruby={false} /></span></b>
            <small>{summary(r)}</small>
          </button>
        ))}
      </div>

      <div className={'dk-layout' + (selecting ? ' selecting' : '')}>
        <Reading reading={reading} files={lesson.files} words={lesson.words} ruby={pref.ruby} setRuby={setRuby}
          where={where} selecting={selecting} setSelecting={setSelecting} chosen={chosen} toggle={toggle}
          vocab={vocab} setChosen={setChosen} onAdd={addChosen} />
        <div className="dk-questions">
          {sections.map((sec) => (
            <Section key={sec.no} lesson={lesson} sec={sec} saved={saved} setSaved={setSaved} signedIn={signedIn}
              ruby={pref.ruby} where={where} selecting={selecting} chosen={chosen} toggle={toggle} />
          ))}
          {!sections.length && <p className="muted">Phần này không có câu hỏi.</p>}
        </div>
      </div>
      {adding && <DeckDialog cards={adding.cards} anchor={adding.el} onClose={() => setAdding(null)} />}
    </>
  );
}

/**
 * Meaning cards for words clicked in a box (the reading, a question): the card opens under the word, inside the box.
 * Returns [open(key, mark, el, text), the card element or null].
 */
function useWordCard(box, words, where) {
  const [card, setCard] = useState(null);
  const open = (key, mark, el, text) => {
    const w = words?.[mark[2]];
    if (!w || !box.current) return;
    if (card?.key === key) { setCard(null); return; }
    const b = box.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const width = Math.min(300, box.current.clientWidth - 16);
    setCard({
      key,
      word: { lemma: mark[2], ...w },
      top: r.bottom - b.top + box.current.scrollTop + 6,
      above: r.top - b.top + box.current.scrollTop - 6,
      left: Math.max(8, Math.min(r.left - b.left, box.current.clientWidth - width - 8)),
      sentence: plain(text),
    });
    speak(w.r || mark[2]);
  };
  const el = card && (
    <WordCard key={card.key} word={card.word} top={card.top} above={card.above} left={card.left} sentence={card.sentence}
      where={where} onClose={() => setCard(null)} />
  );
  return [open, el, () => setCard(null)];
}

/** Marks with the picked words highlighted: ScriptText draws the underline, a class shows the pick. */
function useChosenStyle(box, chosen) {
  useEffect(() => {
    box.current?.querySelectorAll('.w[data-lemma]').forEach((el) => el.classList.toggle('sel', chosen.has(el.dataset.lemma)));
  });
}

function Reading({ reading, files, words, ruby, setRuby, where, selecting, setSelecting, chosen, toggle, vocab, setChosen, onAdd }) {
  const box = useRef(null);
  const [openWord, card, closeCard] = useWordCard(box, words, where);
  useChosenStyle(box, chosen);
  useEffect(closeCard, [reading.no, ruby, selecting]);   // the words moved / the mode changed
  const onWord = (k) => (mark, el) => (selecting ? toggle(mark[2]) : openWord(`${k}-${mark[0]}`, mark, el, reading.passage[k].t));
  // The word list opens below the reading box (the page grows); the box keeps its size and stops following the page
  const [wordsOpen, setWordsOpen] = useState(false);

  return (
    <div className={'dk-left' + (wordsOpen ? ' words-open' : '')}>
    <SettingsItems>
      <label className="check"><input type="checkbox" checked={ruby} onChange={(e) => setRuby(e.target.checked)} /> Furigana</label>
    </SettingsItems>
    <section className="panel dk-read" aria-label="Bài đọc">
      <div className="dk-bar">
        <button type="button" className={'btn small' + (selecting ? '' : ' ghost')} aria-pressed={selecting}
          onClick={() => setSelecting(!selecting)} title="Bấm vào các từ trong bài để chọn, rồi lưu cả loạt vào flashcard">
          {selecting ? 'Xong chọn từ' : 'Chọn từ'}
        </button>
        {chosen.size > 0 && (
          <>
            <button type="button" className="btn small" onClick={onAdd}>+ Lưu {chosen.size} từ vào flashcard</button>
            <button type="button" className="btn small ghost" onClick={() => setChosen(new Set())}>Bỏ chọn</button>
          </>
        )}
      </div>
      {selecting && <p className="note small dk-hint">Đang chọn từ: bấm vào các từ gạch chân trong bài hoặc câu hỏi để chọn / bỏ chọn.</p>}

      <div ref={box} className={'dk-text' + (ruby ? ' furi' : '')} lang="ja">
        <h2 className="dk-title"><Furi text={reading.title} ruby={ruby} /></h2>
        {reading.passage.map((b, k) => {
          if (b.img) {
            return files[b.img]
              ? <img key={k} className={'dk-img' + (b.side ? ' side' : '')} src={files[b.img]} alt={b.alt || 'Hình trong sách'} loading="lazy" />
              : null;
          }
          const text = <ScriptText sentences text={b.t} ruby={ruby} marks={b.w} onWord={onWord(k)} />;
          if (b.src) return <p key={k} className="dk-src">{text}</p>;
          if (b.h) return <h3 key={k} className="dk-h">{text}</h3>;
          if (b.box) {
            return (
              <div key={k} className="dk-box">
                {b.label && <span className="dk-label">{b.label}</span>}
                <p>{text}</p>
              </div>
            );
          }
          return (
            <p key={k} className={'dk-p' + (b.sp ? ' said' : '')}>
              {b.sp && <span className="dk-sp" aria-hidden="true">{b.sp}</span>}
              {text}
            </p>
          );
        })}
        {card}
      </div>

      {vocab.length > 0 && (
        <button type="button" className="dk-words-toggle" aria-expanded={wordsOpen} onClick={() => setWordsOpen(!wordsOpen)}>
          Từ vựng trong bài ({vocab.length})
        </button>
      )}
    </section>
    {wordsOpen && <WordList vocab={vocab} chosen={chosen} toggle={toggle} setChosen={setChosen} onAdd={onAdd} />}
    </div>
  );
}

/** Every word of the reading with its meaning: tick words (or all) and save them to flashcards. */
function WordList({ vocab, chosen, toggle, setChosen, onAdd }) {
  if (!vocab.length) return null;
  const all = vocab.every((v) => chosen.has(v.lemma));
  return (
    <section className="panel vocab dk-words" aria-label="Từ vựng trong bài">
      <div className="dk-words-bar">
        <label className="check">
          <input type="checkbox" checked={all} onChange={() => setChosen(all ? new Set() : new Set(vocab.map((v) => v.lemma)))} /> Chọn tất cả
        </label>
        <button type="button" className="btn small" disabled={!chosen.size} onClick={onAdd}>
          + Lưu {chosen.size || ''} từ vào flashcard
        </button>
      </div>
      <ul>
        {vocab.map((v) => (
          <li key={v.lemma}>
            <label>
              <input type="checkbox" checked={chosen.has(v.lemma)} onChange={() => toggle(v.lemma)} />
              <span className="dk-lemma" lang="ja">{v.lemma}</span>
              {v.r && v.r !== v.lemma && <span className="muted small" lang="ja">{v.r}</span>}
              <span className="dk-vi">{v.vi}</span>
            </label>
            {canSpeak() && (
              <button type="button" className="vadd vsay" title="Đọc" aria-label={`Đọc ${v.lemma}`} onClick={() => speak(v.r || v.lemma)}>
                <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor"
                  strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                </svg>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** One group of questions (Ⅰ, Ⅱ, クイズ…): its own answers, check and history. */
function Section({ lesson, sec, saved, setSaved, signedIn, ruby, where, selecting, chosen, toggle }) {
  const box = useRef(null);
  const [openWord, card, closeCard] = useWordCard(box, lesson.words, where);
  useChosenStyle(box, chosen);
  useEffect(closeCard, [selecting, ruby]);
  const state = saved[sec.no] || EMPTY;
  const update = (fn) => {
    dk.saveSection(lesson.id, sec.no, fn(dk.loadLesson(lesson.id)[sec.no] || EMPTY));
    setSaved(dk.loadLesson(lesson.id));
  };

  const [historyVersion, setHistoryVersion] = useState(0);
  const [grading, setGrading] = useState(false);
  const [gradeError, setGradeError] = useState('');
  const check = async () => {
    setGrading(true);
    setGradeError('');
    try {
      const r = await dk.grade(lesson.id, sec, state.picks, true);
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
    if (!state.checked || state.result || sec.open) return;
    let live = true;
    dk.grade(lesson.id, sec, state.picks, false).then((r) => {
      if (!live) return;
      const st = dk.loadLesson(lesson.id)[sec.no];
      if (st?.checked && st.at === state.at)
        dk.saveSection(lesson.id, sec.no, { ...st, result: r.items, ok: r.ok, all: r.all }, { at: st.at, quiet: true });
      setSaved(dk.loadLesson(lesson.id));
    }).catch(() => {});
    return () => { live = false; };
  }, [lesson.id, sec, state.checked, state.at, state.result, setSaved]);

  const onWord = (mark, el, text) => (selecting ? toggle(mark[2]) : openWord(`${text}-${mark[0]}`, mark, el, text));

  return (
    <section ref={box} className={'panel ex dk-sec' + (ruby ? '' : ' no-furi')} aria-label={plain(sec.question)}>
      <h3 className="q" lang="ja"><Furi text={sec.question} ruby={ruby} /></h3>
      {sec.image && lesson.files[sec.image] && <img className="dk-img" src={lesson.files[sec.image]} alt="Hình của câu hỏi" loading="lazy" />}
      <Answers sec={sec} state={state} setState={update} onCheck={check} grading={grading} gradeError={gradeError}
        onWord={onWord}
        history={signedIn && !sec.open && <History load={dk.attempts} lessonId={lesson.id} no={sec.no}
          version={historyVersion} choiceTotal={choiceCount(sec)} />} />
      {card}
    </section>
  );
}
