import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { course, gradeWorkbookItem, media, mediaJson } from './api.js';
import { useUser } from './Choukai.jsx';
import { saveSpot } from './spot.js';
import InlineAnswer from './InlineAnswer.jsx';
import KanaAnswer from './KanaAnswer.jsx';
import { ScriptText, WordCard, speak } from './words.jsx';
import { plain } from './furigana.jsx';
import { applyWorkbookRowCheck, checkedMarks, checksFromResult, routeFor, rowAnswers, snapshotOf } from './bunkei.js';
import { matchesReference } from './answers.js';
import { sentenceEnds } from './sentences.js';
import { fieldScore, reviewDetails, reviewLabel, workbookScore } from './gradeFeedback.js';
import { SettingsExport, SettingsItems } from './StudySettings.jsx';
import './bunkei.css';

const store = course('bunkei');
const path = (id, file) => 'bunkei/' + id + '/' + file;

function wordPosition(anchor) {
  const rect = anchor.getBoundingClientRect();
  const right = document.documentElement.clientWidth;
  const width = Math.min(300, right - 16);
  return { top: rect.bottom + 6, above: rect.top - 6,
    left: Math.max(8, Math.min(rect.left, right - width - 8)) };
}

function Illustration({ src, alt }) {
  const dialog = useRef(null);
  return <>
    <button type="button" className="bk-picture" aria-label={'Phóng to · ' + alt} onClick={() => dialog.current.showModal()}>
      <img src={src} alt={alt} />Phóng to hình
    </button>
    <dialog ref={dialog} className="bk-zoom" aria-label={alt} onClick={e => { if (e.target === dialog.current) dialog.current.close(); }}>
      <button className="btn" onClick={() => dialog.current.close()}>Đóng ×</button>
      <img src={src} alt={alt} />
    </dialog>
  </>;
}

function Choices({ options, value, label, ruby, change }) {
  return <span className="bk-options" role="group" aria-label={label}>
    {options.map(option => {
      const plain = option.replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1').replaceAll('，', '、');
      return <button type="button" className="btn small" key={plain} aria-pressed={value === plain}
        onClick={() => change(value === plain ? '' : plain)}>
        <ScriptText text={option.replaceAll('，', '、')} ruby={ruby} />
      </button>;
    })}
  </span>;
}

function RowCheck({ label, values, reference, ruby, grade, marks, reviewed, checkingSection }) {
  const [check, setCheck] = useState(null);
  const current = JSON.stringify(values);
  if (check && check.answers !== current) setCheck(null);
  const hasFieldFeedback = marks?.some(mark => mark?.review || mark?.right != null);
  const remainingReference = hasFieldFeedback
    ? marks.filter(mark => !mark?.review && mark?.right == null).map(mark => mark?.answer).filter(Boolean).join(' / ')
    : reference;
  const referenceMatch = marks?.length === values.length && marks.every((mark, f) =>
    mark?.answer && (mark.review?.status === 'EXACT' || matchesReference(values[f], mark.answer)));
  const title = 'Kiểm tra câu ' + label;
  async function submit() {
    const request = { answers: current, busy: true };
    setCheck(request);
    try {
      await grade(label);
      setCheck(previous => previous === request ? null : previous);
    } catch (error) {
      setCheck(previous => previous === request ? { answers: current, error: error.message } : previous);
    }
  }
  return <>
    <button type="button" className="bk-row-check" title={title} aria-label={title}
      disabled={checkingSection || check?.busy || values.some(v => !v.trim())} onClick={submit}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
        strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="m5 12 4 4L19 6" />
      </svg>
    </button>
    <span className="bk-row-feedback" role="status">
      {check?.busy && 'Đang chấm…'}
      {check?.error && <span lang="vi">{check.error}</span>}
      {(reviewed || marks) && remainingReference && <>
        {referenceMatch && <span className="hon-reference-match" role="img" aria-label="Khớp đáp án trong sách">✓</span>}
        <span lang="vi">Đáp án trong sách </span><span lang="ja"><ScriptText text={remainingReference} ruby={ruby} /></span>
      </>}
      <FieldMarks marks={marks} ruby={ruby} />
    </span>
  </>;
}

function Passage({ text, picks, update, solutions, grade, marksFor, reviewed, checkingSection, ruby, passageWords, renderWords }) {
  const ends = sentenceEnds(text);
  return <div className="hon-passage bk-passage" lang="ja">
    {ends.map((end, i) => {
      const start = ends[i-1] || 0;
      const parts = text.slice(start, end).split(/\[([a-z])\]/);
      let offset = plain(text.slice(0, start)).length;
      return <span key={end} className="jp-reading-sentence">
        {parts.map((part, j) => {
          if (j % 2 === 0) {
            const from = offset;
            offset += plain(part).length;
            const marks = passageWords?.filter(([s, e]) => s >= from && e <= offset)
              .map(([s, e, ...word]) => [s - from, e - from, ...word]);
            return renderWords(part, marks, j);
          }
          offset += part.length + 2;
          const value = picks?.[part]?.[0] ?? '';
          const reference = solutions.get(part);
          return <span key={part}>
            <InlineAnswer value={value} minEm={5} label={'Ô ' + part} onChange={v => update(part, 0, v)} />
            {reference && <RowCheck key={String(reviewed)} label={part} values={[value]} reference={reference} ruby={ruby} grade={grade}
              marks={marksFor(part)} reviewed={reviewed} checkingSection={checkingSection} />}
          </span>;
        })}
      </span>;
    })}
  </div>;
}

function ExportDialog({ lesson, no, close }) {
  const dialog = useRef(null);
  const [scope, setScope] = useState(0);
  const [pages, setPages] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { dialog.current.showModal(); }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    let urls = [];
    setPages(null);
    setError('');
    const snapshot = snapshotOf(lesson, store.loadLesson(lesson.id), scope);
    (async () => {
      if (!snapshot.pages.length) return setPages([]);
      const links = await media(snapshot.pages.map(p => path(lesson.id, p.image)));
      const { renderWorkbook } = await import('./workbookRender.js');
      const blobs = await renderWorkbook(snapshot, links, { signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      urls = blobs.map(blob => URL.createObjectURL(blob));
      setPages(blobs.map((blob, i) => ({ blob, src: urls[i] })));
    })().catch(() => { if (!ctrl.signal.aborted) setError('Không tạo được bản xem trước. Hãy thử tải lại bài.'); });
    return () => { ctrl.abort(); urls.forEach(url => URL.revokeObjectURL(url)); };
  }, [lesson, scope]);
  async function download(pdf) {
    setBusy(true);
    try {
      const { workbookPdf, workbookImages } = await import('./workbookRender.js');
      const name = 'Bai-tap-' + lesson.id + (scope ? '-muc-' + scope : '');
      const blobs = pages.map(p => p.blob);
      const file = pdf ? { blob: await workbookPdf(blobs, name), extension: 'pdf' } : await workbookImages(blobs, name);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file.blob);
      a.download = name + '.' + file.extension;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30000);
    } catch { setError('Không tạo được tệp. Vui lòng thử lại.'); }
    finally { setBusy(false); }
  }
  return <dialog className="bk-export" ref={dialog} onCancel={close} aria-label="Xuất bài làm">
    <div className="bk-controls">
      <strong>{lesson.title}</strong>
      <select aria-label="Phạm vi xuất" value={scope} onChange={e => setScope(Number(e.target.value))}>
        <option value={0}>Các trang đã làm</option><option value={no}>Mục {no}</option>
      </select>
      <button className="btn" disabled={!pages?.length || busy} onClick={() => download(true)}>Tải PDF</button>
      <button className="btn" disabled={!pages?.length || busy} onClick={() => download(false)}>Tải ảnh PNG</button>
      <button className="btn" onClick={close}>Đóng ×</button>
    </div>
    {error ? <p role="alert">{error}</p> : !pages ? <p>Đang tạo bản xem trước…</p> :
      pages.length ? pages.map((p,i) => <img key={p.src} src={p.src} alt={'Trang xuất ' + (i+1)} />) :
        <p>Chưa có câu trả lời trong phần này.</p>}
  </dialog>;
}

export default function Bunkei() {
  const user = useUser();
  const locked = !import.meta.env.DEV && !user;
  const [hash, setHash] = useState(location.hash);
  const { id, no } = routeFor(hash);
  const [book, setBook] = useState(null);
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState({});
  const [ruby, setRuby] = useState(true);
  const [preview, setPreview] = useState(false);
  const [retry, setRetry] = useState(0);
  const [grading, setGrading] = useState(null);
  const [sectionChecks, setSectionChecks] = useState({});
  const [wordCard, setWordCard] = useState(null);
  const view = useRef(null);
  useLayoutEffect(() => {
    view.current = { rowRequests: new Map() };
    return () => { view.current = null; };
  }, [id, no, user?.id]);
  useEffect(() => {
    const changed = () => setHash(location.hash);
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  useEffect(() => {
    if (locked) return;
    let active = true;
    setError(false);
    setBook(null);
    setPreview(false);
    const refresh = () => { if (active) setSaved(store.loadLesson(id)); };
    const off = store.onProgress(refresh);
    refresh();
    if (user) store.syncProgress().catch(refresh);
    (async () => {
      const [list, lesson] = await Promise.all([mediaJson('bunkei/index.json'), mediaJson(path(id,'lesson.json'))]);
      const missingText = lesson.sections.some(s => s.blocks.some(block =>
        !block.passage && block.items.some(item => typeof item.text !== 'string' || !item.text.trim())
      ));
      if (missingText) throw new Error('Workbook text is missing');
      const files = lesson.sections.flatMap(s => s.blocks.filter(b => b.illustration)
        .map(b => path(id, b.illustration.file)));
      const urls = files.length ? await media(files) : {};
      if (active) setBook({ list, lesson, urls });
    })().catch(() => { if (active) setError(true); });
    return () => { active = false; off(); store.flush().catch(() => {}); };
  }, [id,user?.id,locked,retry]);
  const go = (to, n) => {
    const url = '#work-' + to + '-' + n;
    history.replaceState(null, '', url);
    setHash(url);
    saveSpot('bunkei', url);
  };
  useEffect(() => { saveSpot('bunkei', '#work-' + id + '-' + no); }, [id,no]);
  useEffect(() => { setWordCard(null); }, [id, no, ruby]);
  useEffect(() => {
    if (!wordCard) return;
    const update = () => setWordCard(current => {
      if (!current?.anchor.isConnected) return null;
      const position = wordPosition(current.anchor);
      if (position.top < 0 || position.above > window.innerHeight) return null;
      if (position.top === current.top && position.left === current.left && position.above === current.above) return current;
      return { ...current, ...position };
    });
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [wordCard]);
  const activeSection = book?.lesson.id === id ? book.lesson.sections[no-1] || book.lesson.sections[0] : null;
  const activeState = saved[activeSection?.no];
  useEffect(() => {
    if (!activeSection || !activeState?.completed || !activeState.checked || activeState.result) return;
    const key = id + '-' + activeSection.no;
    let active = true;
    store.grade(id, activeSection, activeState.picks, false).then(result => {
      if (active) setSectionChecks(previous => ({ ...previous, [key]: { at: activeState.at, result } }));
    }).catch(error => {
      if (active) setSectionChecks(previous => ({ ...previous, [key]: { error: error.message } }));
    });
    return () => { active = false; };
  }, [id, activeSection, activeState]);
  if (locked) return <p className="note">Đăng nhập để mở sách bài tập và lưu bài làm.</p>;
  if (error) return <p role="alert">Không tải được sách bài tập. <button className="btn" onClick={() => setRetry(v => v+1)}>Thử lại</button></p>;
  if (book?.lesson.id !== id) return <p>Đang mở sách…</p>;
  const { lesson, list, urls } = book;
  const section = activeSection;
  const renderWords = (text, marks, key, sentence = text) => <ScriptText key={key} text={text} ruby={ruby}
    marks={marks} focusWords onWord={(mark, anchor) => {
      if (wordCard?.anchor === anchor) { setWordCard(null); return; }
      const word = lesson.words?.[mark[2]];
      if (!word?.vi) return;
      setWordCard({ anchor, word: { lemma: mark[2], ...word }, ...wordPosition(anchor), sentence: plain(sentence) });
      speak(word.r || mark[2]);
    }} />;
  const illustratedBlocks = section.blocks.filter(block => block.illustration);
  const sharedIllustration = illustratedBlocks.length === 1 ? illustratedBlocks[0].illustration : null;
  const solutions = new Map(section.solutions?.map(({ label, text }) => [label, text]));
  const items = section.blocks.flatMap(block => block.items);
  const rowIndexes = new Map(items.map((item, index) => [item.label, index]));
  const n = section.no, state = saved[n] || {};
  const sectionKey = id + '-' + n;
  const check = sectionChecks[sectionKey];
  const result = state.result ?? (check?.at === state.at ? check?.result : null);
  const score = workbookScore(result, state);
  const marksFor = label => {
    const index = rowIndexes.get(label);
    return (items[index] && checkedMarks(items[index], state.picks, state.rowChecks)) ?? result?.items?.[index];
  };
  const first = section.blocks[0].items[0];
  const mode = section.blocks[0].table ? ['表を完成させてください。','Điền các ô còn trống trong bảng theo thứ tự từ trái sang phải.']
    : first.options || first.text?.includes('〔') ? ['正しい答えを選んでください。','Chọn đáp án cho từng vị trí trong câu.']
    : ['例にならって、答えてください。','Làm theo mẫu. Nếu một câu có nhiều chỗ trống, điền lần lượt từ trái sang phải.'];
  const pos = list.findIndex(l => l.id === id);
  const update = (label, f, value) => {
    const current = store.loadLesson(id)[n] || {};
    const picks = current.picks || {};
    if ((picks[label]?.[f] ?? '') === value) return;
    view.current?.rowRequests.delete(label);
    const rowChecks = { ...checksFromResult(items, picks, current.result ?? (check?.at === current.at ? check?.result : null)),
      ...current.rowChecks };
    delete rowChecks[label];
    store.saveSection(id, n, { picks: { ...picks, [label]: { ...picks[label], [f]: value } }, rowChecks, completed: false });
  };
  const move = next => {
    go(id,next);
    document.querySelector('.bk-controls')?.scrollIntoView({ block:'start' });
  };
  const gradeRow = async label => {
    const activeView = view.current;
    const item = items[rowIndexes.get(label)];
    if (!activeView || !item) return;
    const picks = store.loadLesson(id)[n]?.picks ?? {};
    const values = rowAnswers(item, picks);
    if (values.some(v => !v.trim())) return;
    const request = {};
    activeView.rowRequests.set(label, request);
    try {
      const marks = await gradeWorkbookItem(id, n, label, picks[label]);
      if (view.current !== activeView || activeView.rowRequests.get(label) !== request) return;
      const latest = store.loadLesson(id)[n] || {};
      if (JSON.stringify(values) !== JSON.stringify(rowAnswers(item, latest.picks))) return;
      if (!Array.isArray(marks) || !marks.length) throw new Error('Chưa nhận được kết quả. Hãy kiểm tra lại.');
      const previousResult = latest.result ?? (check?.at === latest.at ? check?.result : null);
      store.saveSection(id, n, applyWorkbookRowCheck(items, latest, label, marks, previousResult));
    } finally {
      if (activeView.rowRequests.get(label) === request) activeView.rowRequests.delete(label);
    }
  };
  const toggle = async () => {
    const activeView = view.current;
    activeView?.rowRequests.clear();
    const current = store.loadLesson(id)[n] || {};
    if (current.completed && current.checked) {
      store.saveSection(id, n, { picks: current.picks, completed: false });
      return;
    }
    setGrading(sectionKey);
    setSectionChecks(previous => ({ ...previous, [sectionKey]: null }));
    try {
      const result = await store.grade(id, section, current.picks ?? {}, false);
      if (view.current !== activeView) return;
      if (store.loadLesson(id)[n]?.at !== current.at) {
        setSectionChecks(previous => ({ ...previous, [sectionKey]: { error: 'Đáp án đã thay đổi. Hãy kiểm tra lại.' } }));
        return;
      }
      store.saveSection(id, n, { picks: current.picks, completed: true, checked: true, ok: result.ok, all: result.all, result });
    } catch (error) {
      if (view.current === activeView)
        setSectionChecks(previous => ({ ...previous, [sectionKey]: { error: error.message } }));
    } finally {
      setGrading(null);
    }
  };
  return <div className="hon bk">
    <div className="bk-controls">
      <button className="btn" aria-label="Bài trước" disabled={!pos} onClick={() => go(list[pos-1].id,1)}>‹</button>
      <select aria-label="Chọn bài" value={id} onChange={e => go(e.target.value,1)}>
        {list.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
      </select>
      <button className="btn" aria-label="Bài sau" disabled={pos===list.length-1} onClick={() => go(list[pos+1].id,1)}>›</button>
    </div>
    <SettingsItems>
      <label className="check"><input type="checkbox" checked={ruby} onChange={e => setRuby(e.target.checked)} /> Furigana</label>
      <SettingsExport onClick={() => setPreview(true)} />
    </SettingsItems>
    <div className="hon-workspace hon-workspace-practice">
      <nav className="hon-unit-nav" aria-label="Danh sách bài tập">
        {lesson.sections.map(s => <button key={s.no} aria-current={n===s.no?'step':undefined} data-checked={saved[s.no]?.completed?'':undefined} onClick={() => go(id,s.no)}>
          <span>問題 {s.no}</span><small>Trang {s.blocks.map(b=>b.page).join('–')}{saved[s.no]?.completed &&
            (saved[s.no].checked ? <> · <span aria-hidden="true">✓ </span>Đã kiểm tra</> : ' · Đã đối chiếu')}</small>
        </button>)}
      </nav>
      <div key={id+'-'+n} data-kana-answer-group="" className="hon-unit-content">
        <div className={sharedIllustration ? 'bk-exercise bk-exercise-illustrated' : 'bk-exercise'}>
          <div className="bk-stem">
            <h3 lang="ja">{mode[0]}</h3>
            <p className="muted">{mode[1]}</p>
            {sharedIllustration && <Illustration src={urls[path(id, sharedIllustration.file)]} alt={sharedIllustration.alt} />}
          </div>
          <div className="bk-questions">
            {section.blocks.map(block => {
              const picture = block.illustration;
              return <section className="bk-block" key={block.page}>
                {picture && !sharedIllustration && <Illustration src={urls[path(id, picture.file)]} alt={picture.alt} />}
                {block.bank && <div className="bk-bank" lang="ja">{renderWords(block.bank, block.bankWords)}</div>}
                {block.example && <div className="bk-example" lang="ja">{renderWords(block.example, block.exampleWords)}</div>}
                {block.passage && <Passage text={block.passage} picks={state.picks} update={update} ruby={ruby}
                  solutions={solutions} grade={gradeRow} marksFor={marksFor} reviewed={state.completed} checkingSection={grading !== null}
                  passageWords={block.passageWords} renderWords={renderWords} />}
                {!block.passage && block.items.map(item => {
                  const value = f => state.picks?.[item.label]?.[f] ?? '';
                  const reference = solutions.get(item.label);
                  const label = f => 'Câu ' + item.label + ' ô ' + (f+1);
                  const parts = (item.textDisplay ?? item.text).split(/(〔[^〕]+〕|（　）)/u);
                  return <article className="bk-item" key={item.label}>
                    <div className="hon-inline-sentence" lang="ja">
                      <b>{item.label}) </b>
                      {parts.map((part, i) => {
                        if (i % 2 === 0) return renderWords(part, item.promptWords?.[i], i, item.textDisplay ?? item.text);
                        const f = (i-1)/2;
                        const options = part.startsWith('〔') ? part.slice(1,-1).split('、') : item.options;
                        const change = v => update(item.label, f, v);
                        return options ?
                          <Choices key={i} options={options} value={value(f)} label={label(f)} ruby={ruby} change={change} /> :
                          <InlineAnswer key={i} value={value(f)} minEm={block.table ? 5 : item.fields > 1 ? 3 : 6}
                            label={label(f)} onChange={change} />;
                      })}
                    </div>
                    {parts.length === 1 && <div className="bk-fields">
                      <KanaAnswer className="answer" aria-label={label(0)} value={value(0)}
                        onValue={v => update(item.label,0,v)} placeholder="Viết câu trả lời" />
                    </div>}
                    {reference && <RowCheck key={String(state.completed)} label={item.label} values={rowAnswers(item, state.picks)}
                      reference={reference} ruby={ruby} grade={gradeRow} marks={marksFor(item.label)} reviewed={state.completed}
                      checkingSection={grading !== null} />}
                  </article>;
                })}
              </section>;
            })}
            <div className="bk-controls">
              <button className="btn primary" disabled={grading !== null} onClick={toggle}>
                {grading === sectionKey ? 'Đang chấm…' : state.completed && state.checked ? 'Làm lại bài' : 'Kiểm tra'}
              </button>
              <span className="muted">Ô trợ từ và ô chọn đáp án được tính điểm. Câu tự viết có đáp án mẫu.</span>
              {state.completed && (score.all > 0 || score.pending > 0) && <strong role="status">
                {score.all > 0 && <>Điểm {score.ok}/{score.all} ô</>}
                {score.all > 0 && score.pending > 0 && ' · '}
                {score.pending > 0 && <>{score.pending} ô cần đối chiếu</>}
              </strong>}
            </div>
            {check?.error && <p role="alert">{check.error}</p>}
          </div>
        </div>
        <nav className="hon-footer">
          <button className="btn" disabled={n===1} onClick={() => move(n-1)}>← Mục trước</button>
          <button className="btn" disabled={n===lesson.sections.length} onClick={() => move(n+1)}>Mục tiếp theo →</button>
        </nav>
      </div>
    </div>
    {preview && <ExportDialog lesson={lesson} no={n} close={() => setPreview(false)} />}
    {wordCard && createPortal(<WordCard key={`${wordCard.word.lemma}-${wordCard.top}-${wordCard.left}`} {...wordCard} viewport
      where={`${lesson.title} · 問題 ${n}`} onClose={() => setWordCard(null)} />, document.body)}
  </div>;
}

function FieldMarks({ marks, ruby }) {
  return marks?.map((mark, field) => {
    const right = fieldScore(mark);
    const review = reviewDetails(mark?.review);
    const exact = mark?.review?.status === 'EXACT' || (right === true && !review);
    if (exact) return <span className="bk-field-mark" key={field} lang="vi">
      <strong className="bk-row-match">{marks.length > 1 && `Ô ${field + 1} `}✓ Đạt</strong>
      {(mark.review?.explanation || mark.review?.message) && <details>
        <summary>Vì sao?</summary>
        <span>{mark.review.explanation || mark.review.message}</span>
      </details>}
    </span>;
    if (right == null && !review) return null;
    const label = reviewLabel(review) || (right ? 'Đạt' : right === false ? 'Chưa đạt' : 'Cần đối chiếu');
    return <span className="bk-field-mark" key={field} lang="vi">
      <strong className={right || review?.status === 'ACCEPTED' ? 'bk-row-match' : undefined}>
        {marks.length > 1 && `Ô ${field + 1} `}{right && '✓ '}{label}
      </strong>
      {' · Đáp án trong sách '}<span lang="ja"><ScriptText text={mark.answer} ruby={ruby} /></span>
      {review?.message && <span> · {review.message}</span>}
      {review?.explanation && review.explanation !== review.message && <span> {review.explanation}</span>}
      {review?.evidence?.unverifiedReference && <span> · Cần kiểm tra lại đáp án số hóa.</span>}
      {review?.evidence?.suggestedSentence
        ? <span> Gợi ý <span lang="ja">{review.evidence.suggestedSentence}</span></span>
        : review?.suggestion && review.suggestion !== mark.answer && <span> Gợi ý <span lang="ja">{review.suggestion}</span></span>}
    </span>;
  });
}
