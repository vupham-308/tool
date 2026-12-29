import { useEffect, useRef, useState } from 'react';
import { course, media, mediaJson } from './api.js';
import { useUser } from './Choukai.jsx';
import { saveSpot } from './spot.js';
import InlineAnswer from './InlineAnswer.jsx';
import KanaAnswer from './KanaAnswer.jsx';
import { ScriptText } from './words.jsx';
import { routeFor, snapshotOf } from './bunkei.js';
import { sentenceEnds } from './sentences.js';
import './bunkei.css';

const store = course('bunkei');
const path = (id, file) => 'bunkei/' + id + '/' + file;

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

function Passage({ text, picks, update, ruby }) {
  const ends = sentenceEnds(text);
  return <div className="hon-passage bk-passage" lang="ja">
    {ends.map((end, i) => {
      const parts = text.slice(ends[i-1] || 0, end).split(/\[([a-z])\]/);
      return <span key={end} className="jp-reading-sentence">
        {parts.map((part, j) => j % 2 === 0 ? <ScriptText key={j} text={part} ruby={ruby} /> :
          <InlineAnswer key={part} value={picks?.[part]?.[0] || ''} minEm={5}
            label={'Ô ' + part} onChange={v => update(part, 0, v)} />)}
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
  if (locked) return <p className="note">Đăng nhập để mở sách bài tập và lưu bài làm.</p>;
  if (error) return <p role="alert">Không tải được sách bài tập. <button className="btn" onClick={() => setRetry(v => v+1)}>Thử lại</button></p>;
  if (book?.lesson.id !== id) return <p>Đang mở sách…</p>;
  const { lesson, list, urls } = book;
  const section = lesson.sections[no-1] || lesson.sections[0];
  const n = section.no, state = saved[n] || {};
  const first = section.blocks[0].items[0];
  const mode = section.blocks[0].table ? ['表を完成させてください。','Điền các ô còn trống trong bảng theo thứ tự từ trái sang phải.']
    : first.options || first.text?.includes('〔') ? ['正しい答えを選んでください。','Chọn đáp án cho từng vị trí trong câu.']
    : ['例にならって、答えてください。','Làm theo mẫu. Nếu một câu có nhiều chỗ trống, điền lần lượt từ trái sang phải.'];
  const pos = list.findIndex(l => l.id === id);
  const update = (label, f, value) => {
    const picks = store.loadLesson(id)[n]?.picks || {};
    if ((picks[label]?.[f] ?? '') === value) return;
    store.saveSection(id,n,{ picks: { ...picks, [label]: { ...picks[label], [f]: value } }, completed:false });
  };
  const move = next => {
    go(id,next);
    document.querySelector('.bk-controls')?.scrollIntoView({ block:'start' });
  };
  const toggle = () => {
    const current = store.loadLesson(id)[n] || {};
    store.saveSection(id,n,{ ...current, completed: !current.completed });
  };
  return <div className="hon bk">
    <div className="bk-controls">
      <button className="btn" aria-label="Bài trước" disabled={!pos} onClick={() => go(list[pos-1].id,1)}>‹</button>
      <select aria-label="Chọn bài" value={id} onChange={e => go(e.target.value,1)}>
        {list.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}
      </select>
      <button className="btn" aria-label="Bài sau" disabled={pos===list.length-1} onClick={() => go(list[pos+1].id,1)}>›</button>
      <label className="check"><input type="checkbox" checked={ruby} onChange={e => setRuby(e.target.checked)} /> Furigana</label>
      <button className="btn primary" onClick={() => setPreview(true)}>Xuất bài làm</button>
    </div>
    <div className="hon-workspace hon-workspace-practice">
      <nav className="hon-unit-nav" aria-label="Danh sách bài tập">
        {lesson.sections.map(s => <button key={s.no} aria-current={n===s.no?'step':undefined} data-checked={saved[s.no]?.completed?'':undefined} onClick={() => go(id,s.no)}>
          <span>問題 {s.no}</span><small>Trang {s.blocks.map(b=>b.page).join('–')}{saved[s.no]?.completed && ' · Đã đối chiếu'}</small>
        </button>)}
      </nav>
      <div key={id+'-'+n} data-kana-answer-group="" className="hon-unit-content">
        <h3 lang="ja">{mode[0]}</h3>
        <p className="muted">{mode[1]}</p>
        {section.blocks.map(block => {
          const picture = block.illustration;
          return <section className="bk-block" key={block.page}>
            {picture && <Illustration src={urls[path(id, picture.file)]} alt={picture.alt} />}
            {block.bank && <div className="bk-bank" lang="ja"><ScriptText text={block.bank} ruby={ruby} /></div>}
            {block.example && <div className="bk-example" lang="ja"><ScriptText text={block.example} ruby={ruby} /></div>}
            {block.passage && <Passage text={block.passage} picks={state.picks} update={update} ruby={ruby} />}
            {!block.passage && block.items.map(item => {
              const value = f => state.picks?.[item.label]?.[f] ?? '';
              const label = f => 'Câu ' + item.label + ' ô ' + (f+1);
              const parts = item.text.split(/(〔[^〕]+〕|（　）)/u);
              return <article className="bk-item" key={item.label}>
                <div className="hon-inline-sentence" lang="ja">
                  <b>{item.label}) </b>
                  {parts.map((part, i) => {
                    if (i % 2 === 0) return <ScriptText key={i} text={part} ruby={ruby} />;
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
              </article>;
            })}
          </section>;
        })}
        <div className="bk-controls">
          <button className="btn primary" onClick={toggle}>{state.completed?'Làm lại bài':'Kiểm tra'}</button>
          <span className="muted">Tự đối chiếu với đáp án trong sách.</span>
        </div>
        {state.completed && <Solution rows={section.solutions} ruby={ruby} />}
        <nav className="hon-footer">
          <button className="btn" disabled={n===1} onClick={() => move(n-1)}>← Mục trước</button>
          <button className="btn" disabled={n===lesson.sections.length} onClick={() => move(n+1)}>Mục tiếp theo →</button>
        </nav>
      </div>
    </div>
    {preview && <ExportDialog lesson={lesson} no={n} close={() => setPreview(false)} />}
  </div>;
}

function Solution({ rows, ruby }) {
  return <section className="bk-key" aria-labelledby="bk-key-heading">
    <h3 id="bk-key-heading">Đáp án trong sách</h3>
    {rows?.length ? <dl className="bk-key-rows" lang="ja">
      {rows.map(({ label, text }) => <div key={label}>
        <dt>{label})</dt>
        <dd><ScriptText text={text} ruby={ruby} /></dd>
      </div>)}
    </dl> : <p>Chưa tải được bản chữ của đáp án.</p>}
  </section>;
}
