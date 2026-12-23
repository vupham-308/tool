import { useEffect, useState } from 'react';
import { media, mediaJson } from './api.js';
import { useUser } from './Choukai.jsx';
import { canSpeak, speak } from './words.jsx';
import { saveSpot } from './spot.js';
import { vocabularyLesson } from './vocabulary.js';
import './vocabulary.css';

export default function Vocabulary() {
  const user = useUser();
  const locked = !import.meta.env.DEV && !user;
  const [id, setId] = useState(() => vocabularyLesson(location.hash));
  const [lesson, setLesson] = useState(null);
  const [index, setIndex] = useState([]);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [selected, setSelected] = useState('');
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
      const paths = data.pages.map((page) => `vocabulary/${id}/${page.image}`);
      const urls = await media(paths);
      if (live) {
        setIndex(list);
        setLesson({ ...data, pages: data.pages.map((page, i) => ({ ...page, url: urls[paths[i]] })) });
        saveSpot('vocabulary', `#vocab-${id}`);
      }
    })().catch((e) => live && setError(e.message?.startsWith('Chưa có') ? e.message : 'Chưa tải được từ vựng. Hãy thử lại.'));
    return () => { live = false; };
  }, [id, locked, user?.id, retry]);
  const go = (next) => {
    const hash = `#vocab-${next}`;
    history.replaceState(null, '', hash); setId(next); saveSpot('vocabulary', hash);
  };
  if (locked) return <p className="note">Đăng nhập ở góc trên bên phải để mở từ vựng giáo trình.</p>;
  if (error) return <p className="note bad" role="alert">{error} <button className="btn small ghost" onClick={() => setRetry((n) => n + 1)}>Thử lại</button></p>;
  if (!lesson) return <p className="muted" role="status">Đang tải từ vựng…</p>;
  const count = lesson.pages.reduce((sum, page) => sum + page.entries.length, 0);
  return <section className="jp-vocabulary" aria-label={`Từ vựng bài ${id}`}>
    <div className="vocabulary-toolbar">
      <label className="lesson-pick"><span>Chọn bài</span>
        <select className="lesson-select" aria-label="Chọn bài từ vựng" value={id} onChange={(e) => go(e.target.value)}>
          {index.map((item) => <option key={item.id} value={item.id}>Bài {item.id}　第{item.id}課</option>)}
        </select>
      </label>
      <label>Cỡ trang{' '}<select aria-label="Cỡ trang từ vựng" value={zoom} onChange={(e) => setZoom(Number(e.target.value))}>
        {[100, 125, 150].map((value) => <option key={value} value={value}>{value}%</option>)}
      </select></label>
    </div>
    <h2>Từ vựng · Bài {id}</h2>
    <p className="muted">Đầy đủ cách đọc, chữ Hán, nghĩa tiếng Việt và từ bổ sung theo sách. Bấm biểu tượng loa cạnh từng dòng để nghe bằng giọng máy.</p>
    <p className="muted small">{count} mục có phát âm. <span className="vocabulary-pan-hint">Vuốt ngang trang sách để xem đủ các cột.</span></p>
    {!canSpeak() && <p className="note">Trình duyệt này chưa hỗ trợ đọc tiếng Nhật. Bạn vẫn có thể xem toàn bộ từ vựng.</p>}
    {lesson.pages.map((page, pageIndex) => <section key={page.image} className="vocabulary-book-page" aria-label={`Trang từ vựng ${pageIndex + 1}`}>
      <div className="vocabulary-page-scroll" tabIndex={0} aria-label={`Trang ${pageIndex + 1}, có thể cuộn ngang`}>
        <div className="vocabulary-sheet" style={{ '--vocab-zoom': zoom / 100 }}>
          <img src={page.url} width={page.width} height={page.height} alt={`Từ vựng bài ${id}, trang ${page.sourcePage} trong sách Ngữ pháp: cách đọc, chữ Hán, nghĩa và chú thích tiếng Việt.`} />
          {page.entries.map((entry, i) => <button key={i} type="button"
            className={`vocabulary-speaker${selected === `${pageIndex}-${i}` ? ' is-selected' : ''}`}
            style={{ top: `${entry.y * 100}%` }} disabled={!canSpeak()}
            aria-label={`Phát âm ${entry.reading}`} title={entry.reading}
            onClick={() => { setSelected(`${pageIndex}-${i}`); speak(entry.reading); }}>
            <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
            </svg>
          </button>)}
        </div>
      </div>
    </section>)}
  </section>;
}
