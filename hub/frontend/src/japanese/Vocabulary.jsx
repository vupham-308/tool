import { lazy, Suspense, useEffect, useState } from 'react';
import { mediaJson } from './api.js';
import { useUser } from './Choukai.jsx';
import { canSpeak, speak } from './words.jsx';
import { saveSpot } from './spot.js';
import { vocabularyLesson } from './vocabulary.js';
import LessonEditor from './LessonEditor.jsx';
import './vocabulary.css';

const VOLUME_KEY = 'jp-vocabulary-volume';
const Practice33 = lazy(() => import('./Practice33.jsx'));
const practiceData=import.meta.glob('./practice-lessons/*.json',{import:'default'});
const practiceViews=Object.fromEntries(Object.entries(practiceData).map(([path,read])=>{
  const lesson=Number(path.match(/(\d+)\.json$/)[1]);
  return [lesson,lazy(async()=>{
    const [{default:Practice},{preparePracticeCourse},data]=await Promise.all([
      import('./Practice33.jsx'),import('./practiceCourse.js'),
      import.meta.env.DEV?read():mediaJson('vocabulary/'+lesson+'/practice-v1.json'),
    ]);
    const course=preparePracticeCourse(lesson,data);
    return {default:props=><Practice {...props} lesson={lesson} course={course}/>};
  })];
}));
const corrected = new Map([
  ['trồn', 'trốn'], ['giữ đời hứa), tuân thủ (quy tắc)', 'giữ (lời hứa), tuân thủ (quy tắc)'],
  ['dự thọp]', 'dự [họp]'], ['cảnh sắt, sở cảnh sát', 'cảnh sát, sở cảnh sát'],
  ['lồi ra', 'lối ra'], ['chào hỏi (]-# L#+ : chào)', 'chào hỏi'],
]);

function savedVolume() {
  try {
    const stored = localStorage.getItem(VOLUME_KEY);
    const value = Number(stored);
    if (stored !== null && Number.isInteger(value) && value >= 0 && value <= 100) return value;
  } catch { /* Browser storage can be unavailable. */ }
  return 100;
}

export default function Vocabulary() {
  const user = useUser();
  const locked = !import.meta.env.DEV && !user;
  const [id, setId] = useState(() => vocabularyLesson(location.hash));
  const Practice=id==='33'?Practice33:practiceViews[id];
  const [lesson, setLesson] = useState(null);
  const [index, setIndex] = useState([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [volume, setVolume] = useState(savedVolume);
  const [selected, setSelected] = useState('');
  const [copyStatus, setCopyStatus] = useState(null);
  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(null), 2000);
    return () => clearTimeout(timer);
  }, [copyStatus]);
  useEffect(() => {
    try { localStorage.setItem(VOLUME_KEY, String(volume)); } catch { /* Browser storage can be unavailable. */ }
  }, [volume]);
  useEffect(() => {
    const onHash = () => setId(vocabularyLesson(location.hash));
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    if (locked) return;
    let live = true;
    setLesson(null); setError(''); setSelected('');
    (async () => {
      const list = await mediaJson('vocabulary/index.json');
      if (!list.some((item) => item.id === id)) throw new Error(`Chưa có từ vựng bài ${id}.`);
      const data = await mediaJson(`vocabulary/${id}/lesson.json`);
      if (data.schema !== 2) throw new Error('Chưa có dữ liệu từ vựng dạng chữ cho bài này.');
      if (live) {
        setIndex(list);
        setLesson(data);
        saveSpot('vocabulary', `#vocab-${id}`);
      }
    })().catch((e) => live && setError(e.message?.startsWith('Chưa có') ? e.message : 'Chưa tải được từ vựng. Hãy thử lại.'));
    return () => { live = false; };
  }, [id, locked, user?.id, retry]);
  const go = (next) => {
    const hash = `#vocab-${next}`;
    history.replaceState(null, '', hash); setId(next); saveSpot('vocabulary', hash);
  };
  const playEntry = (entry, key) => {
    if (!canSpeak()) return;
    setSelected(key);
    speak(entry.reading, volume / 100);
  };
  const copyEntry = async (entry, key) => {
    const text = [entry.kana || entry.reading, entry.kanji, entry.meaning].filter(Boolean).join(' — ');
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus({ key, copied: true });
    } catch {
      setCopyStatus({ key, copied: false });
    }
  };
  if (locked) return <p className="note">Đăng nhập ở góc trên bên phải để mở từ vựng giáo trình.</p>;
  if (error) return <p className="note bad" role="alert">{error} <button className="btn small ghost" onClick={() => setRetry((n) => n + 1)}>Thử lại</button></p>;
  if (!lesson || String(lesson.id)!==id) return <p className="muted" role="status">Đang tải từ vựng…</p>;
  const groups = [];
  for (const entry of lesson.pages.flatMap((page) => page.entries)) {
    if (groups.at(-1)?.name !== entry.section) groups.push({ name: entry.section, entries: [] });
    groups.at(-1).entries.push(id==='33' ? {...entry,meaning:corrected.get(entry.meaning) ?? entry.meaning.replace('thoái mái','thoải mái')} : entry);
  }
  const toolbar = <div className="vocabulary-toolbar">
      <label className="lesson-pick"><span>Chọn bài</span>
        <select className="lesson-select" aria-label="Chọn bài từ vựng" value={id} onChange={(e) => go(e.target.value)}>
          {index.map((item) => <option key={item.id} value={item.id}>Bài {item.id}　第{item.id}課</option>)}
        </select>
      </label>
      <label className="vocabulary-volume">
        Âm lượng
        <input aria-label="Âm lượng phát âm" aria-valuetext={`${volume}%`} type="range"
          min="0" max="100" value={volume} onChange={(e) => setVolume(e.target.valueAsNumber)} disabled={!Practice&&!canSpeak()} />
        <span>{volume}%</span>
      </label>
      {user?.role === 'ADMIN' && <LessonEditor key={lesson.id} course="vocabulary" lesson={lesson.id}
        onSaved={() => setRetry((n) => n + 1)} />}
    </div>;
  const table = (practice) => {
    const search = practice?.filter?.trim().toLocaleLowerCase();
    const filtered = !search ? groups : groups.map(group=>({...group,entries:group.entries.filter(entry=>
      [entry.kana,entry.reading,entry.kanji,entry.meaning,practice.lookup(entry.reading)?.meaning]
        .some(text=>text?.toLocaleLowerCase().includes(search)))})).filter(group=>group.entries.length);
    return <>
    <h2>Từ vựng · Bài {id}</h2>
    {!practice && !canSpeak() && <p className="note">Trình duyệt này chưa hỗ trợ đọc tiếng Nhật. Bạn vẫn có thể xem toàn bộ từ vựng.</p>}
    {!filtered.length&&<p role="status">Không tìm thấy từ phù hợp.</p>}
    {filtered.map((group, groupIndex) => (
      <table className="vocabulary-table" key={groupIndex} role="table">
        <caption>{group.name}</caption>
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Cách đọc</th><th scope="col" role="columnheader">Chữ Hán / Cách viết</th><th scope="col" role="columnheader">Nghĩa tiếng Việt</th></tr></thead>
        <tbody role="rowgroup">{group.entries.map((entry, i) => {
          const key = `${groupIndex}-${i}`;
          const word = practice?.lookup(entry);
          const play = () => word ? practice.play(word) : playEntry(entry,key);
          const copyKey = `${lesson.id}-${key}`;
          const rowStatus = copyStatus?.key === copyKey ? copyStatus : null;
          return <tr key={key} role="row" className={selected === key ? 'vocabulary-selected' : undefined}
            onDoubleClick={(e) => { if (!e.target.closest('button')) play(); }}>
            <td lang="ja" role="cell">
              <div className="vocabulary-reading">
                <button type="button" className="vocabulary-speaker" disabled={!word&&!canSpeak()}
                  aria-label={`Phát âm ${entry.reading}`} title="Phát âm bằng giọng Alpha"
                  onClick={play}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
                  </svg>
                </button>
                {word ? <button type="button" className="v33-link" onClick={()=>practice.open(word)}>{entry.kana || entry.reading}</button> : <span>{entry.kana || entry.reading}</span>}
              </div>
            </td>
            <td lang="ja" role="cell"><span>{entry.kanji}</span></td>
            <td role="cell">
              <div className="vocabulary-meaning">
                <span>{entry.meaning}{word && <button className="v33-link v33-examples" onClick={()=>practice.open(word)}>{word.examples.length} ví dụ</button>}</span>
                <button type="button" className="vocabulary-copy"
                  aria-label={`Sao chép từ ${entry.reading}`} title="Sao chép cách đọc, chữ Hán và nghĩa"
                  onClick={() => copyEntry(entry, copyKey)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    {rowStatus?.copied ? <path d="m5 12 4 4L19 6" /> : <>
                      <rect x="8" y="8" width="12" height="12" rx="2" />
                      <path d="M16 4H6a2 2 0 0 0-2 2v10" />
                    </>}
                  </svg>
                </button>
              </div>
              <span role="status" className={rowStatus && !rowStatus.copied ? 'vocabulary-copy-error' : 'vocabulary-copy-status'}>
                {rowStatus && (rowStatus.copied ? 'Đã sao chép' : 'Không sao chép được')}
              </span>
            </td>
          </tr>;
        })}</tbody>
      </table>
    ))}
  </>;
  };
  return <section className={'jp-vocabulary'+(Practice?' v33-page':'')} aria-label={`Từ vựng bài ${id}`}>
    {Practice ? <Suspense fallback={<p role="status">Đang mở Bài {id}…</p>}>
      <Practice key={id+'-'+(user?.id??'guest')} account={user?.id??'guest'} toolbar={toolbar} table={table} volume={volume} setVolume={setVolume} />
    </Suspense> : <>{toolbar}{table()}</>}
  </section>;
}
