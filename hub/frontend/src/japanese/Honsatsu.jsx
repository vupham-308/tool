import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { course, media, mediaJson } from './api.js';
import { ListeningLesson, useUser } from './Choukai.jsx';
import { choiceCount, choiceScore, filled, graded, isText, matchesReference, reopenAnswers } from './answers.js';
import { Furi, kana, plain } from './furigana.jsx';
import { History } from './exercise.jsx';
import { canSpeak, ScriptText, speak, WordCard } from './words.jsx';
import { saveSpot } from './spot.js';
import { reviewDetails, reviewLabel } from './gradeFeedback.js';
import Player from './Player.jsx';
import { withLineTiming } from './playerTiming.js';
import InlineAnswer from './InlineAnswer.jsx';
import KanaAnswer from './KanaAnswer.jsx';
import { DictationProvider, DictationSettings } from './Dictation.jsx';
import LessonEditor from './LessonEditor.jsx';
import { SettingsExport, SettingsItems } from './StudySettings.jsx';
import { answerEm, inlineParts } from './inlineAnswers.js';
import { editPick, HON_TABS, honAssets, honRoute, honSections, honUnitNav, stateOf } from './honsatsu.js';
import './honsatsu.css';

const hon = course('honsatsu');
const mon = course('mondai');
const stores = { honsatsu: hon, mondai: mon };
const readSaved = (id) => ({ honsatsu: hon.loadLesson(id), mondai: mon.loadLesson(id) });
const WorkbookExport = lazy(() => import('./WorkbookExport.jsx'));

export default function Honsatsu() {
  return <DictationProvider><Textbook /></DictationProvider>;
}

function Textbook() {
  const user = useUser();
  const locked = !import.meta.env.DEV && !user;
  const [hash, setHash] = useState(location.hash);
  const id = honRoute(hash).lesson;
  const [index, setIndex] = useState(null);
  const [lesson, setLesson] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [ruby, setRuby] = useState(true);
  const [saved, setSaved] = useState(() => readSaved(id));
  const [exportOpen, setExportOpen] = useState(false);
  useEffect(() => setExportOpen(false), [id, user?.id]);

  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    const update = () => setSaved(readSaved(id));
    update();
    const off = [hon.onProgress(update), mon.onProgress(update)];
    if (user) Promise.all([hon.syncProgress(), mon.syncProgress()]).then(update).catch(update);
    return () => off.forEach((fn) => fn());
  }, [id, user?.id]);
  useEffect(() => {
    if (locked) {
      setLesson(null);
      return;
    }
    let live = true;
    setLesson(null);
    setError('');
    (async () => {
      const list = await mediaJson('honsatsu/index.json');
      if (!list.some((l) => l.id === id))
        throw new Error(
          `Bài ${id} chưa có trong giáo trình số. Hiện có bài ${list.map((l) => l.id).join(', ')}.`,
        );
      const source = await mediaJson(`honsatsu/${id}/lesson.json`);
      const data = { ...source, sections: honSections(source.sections) };
      const names = honAssets(data.sections);
      const urls = names.length ? await media(names.map((n) => `honsatsu/${id}/${n}`)) : {};
      const files = Object.fromEntries(names.map((n) => [n, urls[`honsatsu/${id}/${n}`]]));
      const fixes = await hon.loadTiming(id);
      if (live) {
        setIndex(list);
        setLesson({ ...data, files, fixes });
      }
    })().catch(
      (e) =>
        live &&
        setError(
          e.message?.startsWith('Bài ')
            ? e.message
            : 'Chưa tải được giáo trình. Kiểm tra dữ liệu bài học và thử lại.',
        ),
    );
    return () => {
      live = false;
    };
  }, [id, locked, user?.id, retry]);

  const route = honRoute(hash, lesson?.sections);
  const go = (slug, lessonId = id) => {
    const to = `#hon-${lessonId}-${slug}`;
    history.replaceState(null, '', to);
    setHash(to);
    saveSpot('honsatsu', to);
  };
  useEffect(() => {
    if (!lesson) return;
    const canonical = `#hon-${id}-${route.slug}`;
    saveSpot('honsatsu', canonical);
    if (hash !== canonical) {
      history.replaceState(null, '', canonical);
      setHash(canonical);
    }
  }, [lesson, id, route.slug, hash]);
  if (locked)
    return (
      <p className="note">Đăng nhập ở góc trên bên phải để mở giáo trình và lưu bài làm vào tài khoản.</p>
    );
  if (error)
    return (
      <div className="note bad" role="alert">
        {error}{' '}
        <button className="btn small ghost" onClick={() => setRetry((n) => n + 1)}>
          Thử lại
        </button>{' '}
        <button className="btn small ghost" onClick={() => go('models', '34')}>
          Mở bài 34
        </button>
      </div>
    );
  if (!lesson)
    return (
      <p className="muted" role="status">
        Đang tải giáo trình…
      </p>
    );
  const active = route.unit;
  const units = honUnitNav(lesson.sections, route);
  const currentIndex = lesson.sections.indexOf(active);
  const state = active && stateOf(active, saved);
  const api = active && stores[active.course || 'honsatsu'];
  const update = (fn) => {
    const current = api.loadLesson(id)[active.no] || { picks: {}, checked: false };
    api.saveSection(id, active.no, fn(current));
  };
  const tabGo = (tab) => go(lesson.sections.find((s) => s.tab === tab)?.slug || 'models');

  return (
    <div className={'hon' + (ruby ? '' : ' hon-no-ruby')}>
      <div className="lessons">
        <label className="lesson-pick">
          <span className="sr-only">Chọn bài giáo trình</span>
          <select className="lesson-select" value={id} onChange={(e) => go('models', e.target.value)}>
            {index.map((l) => (
              <option key={l.id} value={l.id}>
                Bài {l.id}　{l.title}
              </option>
            ))}
          </select>
          <span className="hon-edition">Honsatsu II</span>
        </label>
        {user?.role === 'ADMIN' && active?.course !== 'mondai' &&
          <LessonEditor key={id} course="honsatsu" lesson={id} onSaved={() => setRetry((n) => n + 1)} />}
        <span className="muted small">
          {user ? 'Đáp án tự động lưu vào tài khoản.' : 'Đáp án tự động lưu trên trình duyệt này.'}
        </span>
      </div>
      <section className="hon-banner" aria-label="Bài học">
        <div>
          <span className="hon-eyebrow">BÀI {id} · GIÁO TRÌNH CHÍNH</span>
          <h2 lang="ja">
            <Furi text={lesson.subtitle} ruby={ruby} />
          </h2>
          <p>{lesson.description}</p>
        </div>
      </section>
      <div className="hon-nav" aria-label="Nội dung bài học">
        <nav>
          {HON_TABS.map((tab) => (
            <button
              type="button"
              key={tab.id}
              aria-current={route.tab === tab.id ? 'page' : undefined}
              onClick={() => tabGo(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>
      </div>
      <SettingsItems>
        <label className="check">
          <input type="checkbox" checked={ruby} onChange={(e) => setRuby(e.target.checked)} /> Furigana
        </label>
        <DictationSettings />
        {lesson.workbook?.pages?.length > 0 && ['practice', 'exercises'].includes(route.tab) &&
          <SettingsExport onClick={() => setExportOpen(true)} />}
      </SettingsItems>
      {exportOpen && lesson.workbook?.pages?.length > 0 && <Suspense fallback={<p role="status">Đang mở bản xuất…</p>}>
        <WorkbookExport key={`${id}-${user?.id || 'local'}`} lesson={lesson} scope={route.tab} user={user} onClose={() => setExportOpen(false)} />
      </Suspense>}
      <>
        {route.tab === 'practice' && (
          <nav className="hon-practice-groups" aria-label="Nhóm luyện tập">
            {[
              ['b', 'B · Vận dụng'],
              ['c', 'C · Giao tiếp'],
            ].map(([group, label]) => (
              <button
                key={group}
                type="button"
                className="btn small ghost"
                aria-pressed={active.slug.startsWith(group)}
                onClick={() => go(`${group}1`)}
              >
                {label}
              </button>
            ))}
          </nav>
        )}
        <div className={'hon-workspace' + (['practice', 'exercises'].includes(route.tab) ? ' hon-workspace-practice' : '')}>
          {units.length > 1 && (
            <nav className="hon-unit-nav" aria-label="Chọn mục">
              {units.map((s) => {
                const status = stateOf(s, saved);
                const completed = s.course === 'mondai' && status.completed;
                const label = completed ? 'Đã hoàn thành' : status.checked ? 'Đã kiểm tra' : '';
                return (
                  <button
                    type="button"
                    key={s.slug}
                    aria-current={s.slug === active.slug ? 'step' : undefined}
                    data-checked={label ? '' : undefined}
                    onClick={() => go(s.slug)}
                  >
                    <span>{s.label}</span>
                    <small>{s.short}{label && <span className="hon-unit-checked"> · {label}</span>}</small>
                  </button>
                );
              })}
            </nav>
          )}
          <div className="hon-unit-content">
            {active.course !== 'mondai' && <UnitHeading unit={active} ruby={ruby} go={go} />}
            {active.course === 'mondai' ? (
              <MondaiUnit key={id} id={id} no={active.no} unit={active} ruby={ruby} user={user} />
            ) : active.kind === 'models' ? (
              <Models unit={active} ruby={ruby} go={go} />
            ) : active.kind === 'dialogue' ? (
              <Dialogue
                key={active.slug}
                lesson={lesson}
                unit={active}
                user={user}
                ruby={ruby}
                onFixes={(lines) => setLesson((l) => ({ ...l, fixes: { ...l.fixes, [active.no]: lines } }))}
              />
            ) : active.kind === 'roleplay' ? (
              <Roleplay
                key={active.slug}
                unit={active}
                state={state}
                update={update}
                ruby={ruby}
                files={lesson.files}
              />
            ) : (
              <Task
                key={`${id}-${active.slug}`}
                lesson={lesson}
                unit={active}
                api={api}
                state={state}
                update={update}
                ruby={ruby}
                user={user}
              />
            )}
            <nav className="hon-footer" aria-label="Tiếp tục bài học">
              <button
                className="btn ghost"
                disabled={currentIndex === 0}
                onClick={() => go(currentIndex > 0 ? lesson.sections[currentIndex - 1].slug : 'models')}
              >
                ← Mục trước
              </button>
              <button className="btn" onClick={() => go(lesson.sections[currentIndex + 1]?.slug || 'models')}>
                {lesson.sections[currentIndex + 1] ? 'Mục tiếp theo →' : 'Về mẫu câu'}
              </button>
            </nav>
          </div>
        </div>
      </>
    </div>
  );
}

function UnitHeading({ unit, ruby, go, question }) {
  const japanese = question || unit.instructionJa;
  return (
    <header className="hon-unit-heading">
      {!japanese && <div>
        <span className="hon-eyebrow">{unit.label} · TRANG {unit.page}</span>
        <h3>{unit.title}</h3>
      </div>}
      {(japanese || unit.instruction) && <div className="hon-instruction">
        {japanese && <h3 lang="ja"><Furi text={japanese} ruby={ruby} /></h3>}
        {unit.instruction && <p className="muted small" lang="vi">{unit.instruction}</p>}
      </div>}
      {unit.grammar?.length > 0 && <button className="btn small ghost" onClick={() => go('models')}>Xem mẫu câu</button>}
    </header>
  );
}

function Models({ unit, ruby, go }) {
  return (
    <div className="hon-models">
      {unit.patterns.map((p) => (
        <section className="panel" key={p.id} id={p.id}>
          <span className="hon-eyebrow">{p.label}</span>
          <h3 lang="ja">
            <Furi text={p.form} ruby={ruby} />
          </h3>
          <p>{p.meaning}</p>
          <p className="hon-rule">{p.rule}</p>
          <p className="hon-jp" lang="ja">
            <Furi text={p.example} ruby={ruby} />
          </p>
          <p className="muted">{p.vi}</p>
          <button className="btn small ghost" onClick={() => go(p.practice)}>
            Luyện mẫu này →
          </button>
        </section>
      ))}
    </div>
  );
}

function Dialogue({ lesson, unit, user, ruby, onFixes }) {
  const [role, setRole] = useState('');
  const fix = lesson.fixes?.[unit.no];
  const script = withLineTiming(unit.script, fix);
  return (
    <div className="hon-dialogue">
      <section className="panel">
        <h3 lang="ja">
          <Furi text={unit.heading} ruby={ruby} />
        </h3>
        <p>{unit.context}</p>
        <Picture src={lesson.files[unit.image]} alt="Tình huống hội thoại trong bài" />
        <div className="hon-role-buttons" role="group" aria-label="Vai luyện nói">
          <button className="btn small ghost" aria-pressed={!role} onClick={() => setRole('')}>
            Xem cả hội thoại
          </button>
          {unit.roles.map((r) => (
            <button key={r} className="btn small ghost" aria-pressed={role === r} onClick={() => setRole(r)}>
              Luyện vai {r}
            </button>
          ))}
        </div>
        <p className="muted small">
          {role
            ? `Lời của ${role} được ẩn. Tự nói phần của bạn trước khi nghe lại.`
            : 'Nghe cả đoạn, sau đó chọn một vai và tập nói theo.'}
        </p>
      </section>
      <section className="panel listen" aria-label="Hội thoại và audio">
        <Player
          key={unit.track}
          script={script}
          concealedSpeakers={role ? [role] : []}
          where={`${lesson.title} · 会話`}
          words={lesson.words}
        />
      </section>
    </div>
  );
}

function Picture({ src, alt }) {
  const dialog = useRef(null);
  if (!src) return null;
  return (
    <>
      <button type="button" className="hon-picture" onClick={() => dialog.current.showModal()} aria-label={`Phóng to hình: ${alt}`}>
        <img src={src} alt={alt} />
        <span>Phóng to hình ⤢</span>
      </button>
      <dialog ref={dialog} className="hon-image-dialog" aria-label={alt}
        onClick={(e) => { if (e.target === e.currentTarget) dialog.current.close(); }}>
        <button type="button" className="btn hon-image-close" onClick={() => dialog.current.close()} autoFocus>Đóng ×</button>
        <img src={src} alt={alt} />
      </dialog>
    </>
  );
}

function Roleplay({ unit, state, update, ruby, files }) {
  const [variant, setVariant] = useState(0);
  const [role, setRole] = useState('B');
  const [revealed, setRevealed] = useState({});
  const dialogue = unit.variants[variant];
  return (
    <section className="panel">
      <Picture src={files[dialogue.image || unit.image]} alt="Tranh tình huống luyện hội thoại" />
      <div className="hon-role-controls">
        <label>
          Tình huống
          <select
            value={variant}
            onChange={(e) => {
              setVariant(Number(e.target.value));
              setRevealed({});
            }}
          >
            {unit.variants.map((v, i) => (
              <option key={i} value={i}>
                {v.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Vai của bạn
          <select
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setRevealed({});
            }}
          >
            <option>A</option>
            <option>B</option>
          </select>
        </label>
      </div>
      <ol className="hon-turns">
        {dialogue.turns.map((line, i) => (
          <li key={`${variant}-${role}-${i}`}>
            <b>{line.sp}</b>
            <div>
              {line.sp === role ? (
                <>
                  <div className="hon-turn-answer">
                    <KanaAnswer
                      className="answer"
                      aria-label={`Lượt ${i + 1}, vai ${role}`}
                      placeholder="Nói hoặc gõ câu trả lời"
                      value={state.picks?.[variant]?.[i + 1] || ''}
                      onValue={(value) => update((st) => editPick(st, variant, i + 1, value))}
                    />
                  </div>
                  <button type="button" className="hon-reveal" aria-expanded={!!revealed[i]}
                    onClick={() => setRevealed((r) => ({ ...r, [i]: !r[i] }))}>
                    {revealed[i] ? 'Ẩn câu mẫu' : 'Xem câu mẫu'}
                  </button>
                  {revealed[i] && <span lang="ja"><Furi text={line.t} ruby={ruby} /></span>}
                </>
              ) : (
                <span lang="ja">
                  <Furi text={line.t} ruby={ruby} />
                </span>
              )}
              {line.sp !== role && canSpeak() && (
                <button className="btn small ghost" onClick={() => speak(kana(line.t))}>
                  Đọc bằng giọng Alpha
                </button>
              )}
            </div>
          </li>
        ))}
      </ol>
      <div className="hon-writing">
        <span id="hon-roleplay-writing">Ghi lại hội thoại hoặc cách trả lời của bạn</span>
        <KanaAnswer
          aria-labelledby="hon-roleplay-writing"
          as="textarea"
          rows={4}
          value={state.picks?.[variant]?.[0] || ''}
          onValue={(value) => update((st) => editPick(st, variant, 0, value))}
        />
      </div>
      <p className="muted small">
        Tự đối chiếu: dùng đúng mẫu câu, phản hồi đúng tình huống và nói được cả lượt của mình. Phần này không
        chấm tự động.
      </p>
    </section>
  );
}

function ReadingPassage({ lesson, unit, ruby }) {
  const box = useRef(null);
  const [card, setCard] = useState(null);
  useEffect(() => {
    setCard(null);
  }, [unit, ruby]);
  useEffect(() => {
    const close = () => setCard(null);
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, []);
  const openWord = (mark, el) => {
    const word = lesson.words?.[mark[2]];
    if (!word || !box.current) return;
    if (card?.key === mark[0]) { setCard(null); return; }
    const b = box.current.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const width = Math.min(300, box.current.clientWidth - 16);
    setCard({
      key: mark[0], word: { lemma: mark[2], ...word },
      top: r.bottom - b.top + box.current.scrollTop + 6,
      above: r.top - b.top + box.current.scrollTop - 6,
      left: Math.max(8, Math.min(r.left - b.left, box.current.clientWidth - width - 8)),
    });
    speak(mark[3] || word.r || mark[2]);
  };
  return (
    <div ref={box} className="hon-passage" lang="ja">
      <ScriptText sentences text={unit.passage} ruby={ruby} marks={unit.passageWords} onWord={openWord} />
      {card && <WordCard key={card.key} {...card} sentence={plain(unit.passage)}
        where={`${lesson.title} · ${unit.label}`} onClose={() => setCard(null)} />}
    </div>
  );
}

function Task({ lesson, unit, api, state, update, ruby, user }) {
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [retryDraft, setRetryDraft] = useState(null);
  const retry = state.checked && retryDraft?.at === state.at ? retryDraft : null;
  const score = choiceScore(unit, state);
  const retryQuestion = useRef(null);
  const retryItem = retry?.item;
  useEffect(() => {
    retryQuestion.current?.querySelector('input, textarea, .hon-options button')?.focus({ preventScroll: true });
  }, [retryItem]);
  const live = useRef(true);
  const current = useRef(state);
  current.current = state;
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    if (!state.checked || state.result || unit.open) return;
    let mounted = true;
    const at = state.at;
    api
      .grade(lesson.id, unit, state.picks, false)
      .then((result) => {
        const latest = api.loadLesson(lesson.id)[unit.no];
        if (mounted && latest?.at === at && latest.checked)
          api.saveSection(lesson.id, unit.no, { ...latest, result: result.items, ok: result.ok, all: result.all }, { at, quiet: false });
      })
      .catch((e) => mounted && setError(e.message));
    return () => {
      mounted = false;
    };
  }, [state.checked, state.at, !!state.result, unit, api, lesson.id]);
  const check = async (retryItem = null) => {
    const snapshot = current.current;
    const picks = retryItem
      ? { ...snapshot.picks, [retryItem.item]: retryItem.picks }
      : snapshot.picks;
    setGrading(true);
    setError('');
    try {
      const r = await api.grade(lesson.id, unit, picks, true);
      if (live.current && current.current.at === snapshot.at) {
        update((st) => ({ ...st, picks, checked: true, result: r.items, ok: r.ok, all: r.all }));
        setRetryDraft(null);
        setVersion((v) => v + 1);
      }
    } catch (e) {
      if (live.current) setError(e.message || 'Không chấm được bài. Thử lại.');
    } finally {
      if (live.current) setGrading(false);
    }
  };
  const choose = (i, f, value) => {
    if (retry?.item === i) {
      setRetryDraft((draft) => ({ ...draft, picks: { ...draft.picks, [f]: value } }));
    } else update((st) => editPick(st, i, f, value));
  };
  const field = (it, i, f, spec, inline = false) => {
    const retrying = retry?.item === i;
    const checked = state.checked && !retrying;
    const mark = checked ? state.result?.[i]?.[f] : null;
    const value = (retrying ? retry.picks : state.picks?.[i])?.[f] || '';
    const label = `${unit.label}, câu ${it.part || i + 1}, ${spec.label || `ô ${f + 1}`}`;
    if (inline)
      return (
        <InlineAnswer
          value={value}
          minEm={it.answerWidths?.[f] ?? answerEm(it.answer?.[f])}
          label={label}
          disabled={grading || checked}
          onChange={(v) => choose(i, f, v)}
        />
      );
    if (spec.options)
      return (
        <div className="hon-options" role="group" aria-label={label}>
          {spec.options.map((option, index) => (
            <button
              type="button"
              key={option}
              disabled={grading || checked}
              aria-pressed={value === option}
              className={
                'btn small ghost' +
                (mark?.answer === option ? ' hon-right' : '') +
                (value === option && mark && !mark.right ? ' hon-wrong' : '')
              }
              onClick={() => choose(i, f, option)}
            >
              <Furi text={spec.choices?.[index] ?? option} ruby={ruby} />
            </button>
          ))}
        </div>
      );
    if (spec.multiline)
      return (
        <KanaAnswer
          as="textarea"
          aria-label={label}
          rows={5}
          value={value}
          disabled={grading || checked}
          onValue={(value) => choose(i, f, value)}
        />
      );
    return (
      <KanaAnswer
        type="text"
        aria-label={label}
        className="answer"
        value={value}
        disabled={grading || checked}
        onValue={(value) => choose(i, f, value)}
        placeholder="Viết câu trả lời"
      />
    );
  };
  return (
    <section className="panel hon-task">
      {unit.passage && <ReadingPassage lesson={lesson} unit={unit} ruby={ruby} />}
      {unit.images?.length > 0 && <div className="hon-choice-pictures" aria-label="Các tranh lựa chọn">
        {unit.images.map((name, i) => {
          const label = unit.imageLabels?.[i] ?? i + 1;
          return <div key={name}>
            <b>{label}</b>
            <Picture src={lesson.files[name]} alt={`Tranh lựa chọn ${label} · ${unit.label}`} />
          </div>;
        })}
      </div>}
      <Picture src={lesson.files[unit.image]} alt={`Hình ${unit.label} trong sách`} />
      {unit.sourceImages?.map((name, i) => (
        <Picture key={name} src={lesson.files[name]} alt={`Phần tiếp theo ${i + 1} · ${unit.label}`} />
      ))}
      {unit.example && (
        <div className={'hon-example-box' + (unit.exampleImage ? ' has-picture' : '')}>
          <Picture src={lesson.files[unit.exampleImage]} alt={`Tranh ví dụ · ${unit.label}`} />
          <div className="hon-question-content">
            <b>例 · Ví dụ</b>
            <p lang="ja">
              <Furi text={unit.example} ruby={ruby} />
            </p>
            {unit.exampleVi && <p className="muted small" lang="vi">{unit.exampleVi}</p>}
          </div>
        </div>
      )}
      <ol className="hon-task-items" data-kana-answer-group>
        {unit.items.map((it, i) => {
          const fields = it.fields || unit.fields;
          const prompt = it.promptDisplay?.replace(/\s/gu, '') === it.prompt?.replace(/\s/gu, '')
            ? it.promptDisplay ?? it.prompt
            : it.prompt;
          const parts = inlineParts(prompt, fields);
          const retrying = retry?.item === i;
          const marks = state.checked && !retrying ? state.result?.[i] : null;
          const optionMarks = marks?.filter((m, f) => m && !isText(fields[f])) ?? [];
          const wrong = optionMarks.some((mark) => !mark.right);
          const referenceAnswers = marks?.filter((m, f) => m?.answer && (isText(fields[f]) || !m.right)) ?? [];
          const textMarks = marks?.flatMap((m, f) => m?.answer && isText(fields[f]) ? [{ answer: m.answer, review: m.review, f }] : []) ?? [];
          const referenceMatch = textMarks.length > 0 && !wrong && textMarks.every(({ answer, review, f }) =>
            review?.status === 'EXACT' ||
            matchesReference(state.picks?.[i]?.[f], answer));
          const gradedFields = !unit.open && !it.example ? graded(it) : [];
          const canRetry = state.checked && gradedFields.some(Boolean);
          return (
            <li key={i}>
              <div className={'hon-question-layout' + (it.image ? ' has-picture' : '')}>
                <Picture
                  src={lesson.files[it.image]}
                  alt={it.imageAlt || `Tranh câu ${it.part || i + 1} · ${unit.label}`}
                />
                <div className="hon-question-content" ref={retrying ? retryQuestion : null}>
                  {it.promptImage && (
                    <Picture src={lesson.files[it.promptImage]} alt={`Đề câu ${i + 1} · ${unit.label}`} />
                  )}
                  <div className="hon-task-head">
                    <b>{it.part || `${i + 1})`}</b>
                    <div className="hon-task-item-actions">
                      {optionMarks.length > 0 && (
                        <span className={wrong ? 'bad-text' : 'hon-good-text'}>
                          {wrong ? 'Cần xem lại' : 'Đúng'}
                        </span>
                      )}
                      {canRetry && !retry && (
                        <button type="button" className="btn small ghost" aria-label={`Làm lại câu ${i + 1}`}
                          disabled={grading} onClick={() => {
                            setError('');
                            setRetryDraft({ item: i, at: state.at, picks: { ...state.picks?.[i] } });
                          }}>
                          Làm lại câu này
                        </button>
                      )}
                    </div>
                  </div>
                  {prompt && !parts && (
                    <p className="hon-question-prompt" lang="ja">
                      <Furi text={prompt} ruby={ruby} />
                    </p>
                  )}
                  {it.promptVi && <p className="muted small" lang="vi">{it.promptVi}</p>}

                  {it.hint && <p className="muted small">{it.hint}</p>}
                  {parts ? (
                    <div className="hon-inline-sentence" lang="ja">
                      {parts[0] && (
                        <span className="hon-sentence-text">
                          <Furi text={parts[0]} ruby={ruby} />
                        </span>
                      )}
                      {fields.map((spec, f) => (
                        <span className="hon-sentence-clause" key={f}>
                          {field(it, i, f, spec, true)}
                          {parts[f + 1] && (
                            <span className="hon-sentence-text">
                              <Furi text={parts[f + 1]} ruby={ruby} />
                            </span>
                          )}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="hon-fields">
                      {fields.map((spec, f) => (
                        <div className="hon-field" key={f}>
                          {spec.label && <span>{spec.label}</span>}
                          {field(it, i, f, spec)}
                        </div>
                      ))}
                    </div>
                  )}
                  {referenceAnswers.length > 0 && (
                    <p className="hon-correction">
                      {referenceMatch && <span className="hon-reference-match" role="img" aria-label="Khớp đáp án tham khảo">✓</span>}
                      {unit.referenceSample ? 'Đáp án mẫu' : 'Đáp án trong sách'}{' '}
                      <span lang="ja">
                        <Furi
                          text={referenceAnswers.map((m) => m.answer).join(' / ')}
                          ruby={ruby}
                        />
                      </span>
                    </p>
                  )}
                  {textMarks.map(({ review: rawReview, f }) => {
                    if (rawReview?.status === 'EXACT' && (rawReview.explanation || rawReview.message)) return (
                      <details className="hon-correction" key={f}>
                        <summary>{fields.length > 1 ? `Vì sao ô ${f + 1} đúng?` : 'Vì sao?'}</summary>
                        <p>{rawReview.explanation || rawReview.message}</p>
                      </details>
                    );
                    const review = reviewDetails(rawReview);
                    if (!review || (!review.message && !review.explanation && !reviewLabel(review))) return null;
                    const typed = String(state.picks?.[i]?.[f] ?? '');
                    const { status, start, end } = review;
                    const label = reviewLabel(review);
                    return (
                      <div key={f} className="hon-correction">
                        {fields.length > 1 && <strong>Ô {f + 1} · </strong>}
                        {label && <strong>{label}{review.message && ' · '}</strong>}
                        {review.message}
                        {review.explanation && review.explanation !== review.message && <span> {review.explanation}</span>}
                        {review.evidence?.unverifiedReference && <span> · Cần kiểm tra lại đáp án số hóa.</span>}
                        {review.suggestion && (review.explanation || review.evidence?.suggestedSentence) &&
                          <div lang="ja">{review.evidence?.suggestedSentence ?? review.suggestion}</div>}
                        {start >= 0 && end > start && end <= typed.length && (
                          <div lang="ja">{typed.slice(0, start)}<u className={status === 'INCORRECT' ? 'bad-text' : undefined} style={{ textDecorationThickness: '2px', textUnderlineOffset: '0.2em' }}>{typed.slice(start, end)}</u>{typed.slice(end)}</div>
                        )}
                      </div>
                    );
                  })}
                  {it.sample && (
                    <details>
                      <summary>Câu tham khảo · Tự đối chiếu</summary>
                      <p lang="ja">
                        <Furi text={it.sample} ruby={ruby} />
                      </p>
                    </details>
                  )}
                  {state.checked && !retrying && it.explanation && <p className="muted small">{it.explanation}</p>}
                  {retrying && (
                    <div className="hon-task-item-retry">
                      {error && <p className="bad-text" role="alert">{error}</p>}
                      <button type="button" className="btn small"
                        disabled={grading || !gradedFields.every((g, f) => !g || String(retry.picks[f] ?? '').trim())}
                        onClick={() => check(retry)}>
                        {grading ? 'Đang chấm…' : 'Kiểm tra câu này'}
                      </button>
                      <button type="button" className="btn small ghost" disabled={grading} onClick={() => {
                        setRetryDraft(null);
                        setError('');
                      }}>
                        Hủy làm lại
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {error && !retry && (
        <p className="bad-text" role="alert">
          {error}
        </p>
      )}
      <div className="hon-task-actions">
        {!unit.open &&
          (!state.checked ? (
            <button className="btn" disabled={!filled(unit, state.picks) || grading} onClick={() => check()}>
              {grading ? 'Đang chấm…' : 'Kiểm tra'}
            </button>
          ) : (
            <>
              {score ? <b className="score">Đúng {score.ok}/{score.all}</b>
                : <span className="muted small">{state.result ? 'Đã hiện đáp án' : 'Đã kiểm tra'}</span>}
              <button
                className="btn ghost"
                disabled={!!retry || grading}
                onClick={() => {
                  setRetryDraft(null);
                  update(reopenAnswers);
                  setError('');
                }}
              >
                Làm lại bài
              </button>
            </>
          ))}
        {unit.open ? (
          <span className="muted small">
            Bài làm tự động lưu. Đối chiếu nội dung và mẫu câu, không chấm đúng/sai.
          </span>
        ) : (
          !state.checked && (
            <span className="muted small">
              {filled(unit, state.picks)
                ? 'Kiểm tra để xem đáp án và tự đối chiếu.'
                : 'Trả lời đủ các ô để kiểm tra.'}
            </span>
          )
        )}
      </div>
      {user && !unit.open && (
        <History load={api.attempts} lessonId={lesson.id} no={unit.no} version={version} choiceTotal={choiceCount(unit)} />
      )}
    </section>
  );
}

function MondaiUnit({ id, no, unit, ruby, user }) {
  const [lesson, setLesson] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let live = true;
    setError('');
    setLesson(null);
    (async () => {
      const [data, fixes] = await Promise.all([mediaJson(`mondai/${id}/lesson.json`), mon.loadTiming(id)]);
      const sections = data.sections.filter((s) => s.no === 1 || s.no === 2);
      if (sections.length !== 2) throw new Error('Chưa có đủ hai bài nghe.');
      const names = [
        ...new Set(sections.map((s) => s.image).filter(Boolean)),
      ];
      const urls = await media(names.map((n) => `mondai/${id}/${n}`));
      if (live)
        setLesson({
          ...data,
          sections,
          fixes,
          files: Object.fromEntries(names.map((n) => [n, urls[`mondai/${id}/${n}`]])),
        });
    })().catch(() => live && setError('Chưa tải được bài nghe. Thử lại khi có kết nối.'));
    return () => {
      live = false;
    };
  }, [id, retry]);
  if (error)
    return (
      <p className="note bad" role="alert">
        {error}{' '}
        <button className="btn small ghost" onClick={() => setRetry((v) => v + 1)}>
          Thử lại
        </button>
      </p>
    );
  if (!lesson) return <p className="muted">Đang tải bài nghe…</p>;
  return (
    <div className="hon-listening">
      {user?.role === 'ADMIN' && <div>
        <LessonEditor key={id} course="mondai" lesson={id} onSaved={() => setRetry((n) => n + 1)} />
      </div>}
      <UnitHeading unit={unit} ruby={ruby} question={lesson.sections.find((s) => s.no === no)?.question} />
      <ListeningLesson
        lesson={lesson}
        section={no}
        api={mon}
        signedIn={!!user}
        source="Honsatsu 問題"
        admin={import.meta.env.DEV || user?.role === 'ADMIN'}
        onFixes={(section, lines) => setLesson((l) => ({ ...l, fixes: { ...l.fixes, [section]: lines } }))}
        showSections={false}
        showQuestion={false}
      />
    </div>
  );
}
