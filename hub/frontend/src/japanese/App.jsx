import { useEffect, useState } from 'react';
import Choukai from './Choukai.jsx';
import Dokkai from './Dokkai.jsx';

// One big tab "Tiếng Nhật"; inside it, one part per book: Nghe hiểu (#26-1) and Đọc hiểu (#doc-26-1).
const PARTS = [
  { id: 'choukai', name: 'Nghe hiểu', hash: '', about: 'Choukai Tasuku 25: nghe audio, script chạy theo từng câu, làm bài tập rồi chấm theo đáp án cuối sách.' },
  { id: 'dokkai', name: 'Đọc hiểu', hash: '#doc', about: '初級で読めるトピック25: đọc bài có furigana, bấm từ để xem nghĩa và lưu vào flashcard, làm câu hỏi rồi chấm.' },
];
const partOf = () => (location.hash.startsWith('#doc') ? 'dokkai' : 'choukai');

export default function App() {
  const [part, setPart] = useState(partOf);
  useEffect(() => {
    const on = () => setPart(partOf());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (p) => {
    if (p.id === part) return;
    history.replaceState(null, '', p.hash || location.pathname + location.search);
    setPart(p.id);
  };
  const now = PARTS.find((p) => p.id === part);

  return (
    <>
      <tb-topbar current="jp" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        <header className="tb-head">
          <div className="tb-tile"><tb-art name="jp" /></div>
          <div>
            <h1>Tiếng Nhật</h1>
            <p>Minna no Nihongo II. {now.about}</p>
          </div>
        </header>
        <div className="parts" role="tablist" aria-label="Phần học">
          {PARTS.map((p) => (
            <button key={p.id} type="button" role="tab" className="part-tab" aria-selected={p.id === part} onClick={() => go(p)}>{p.name}</button>
          ))}
        </div>
        {part === 'dokkai' ? <Dokkai key="dokkai" /> : <Choukai key="choukai" />}
      </main>
    </>
  );
}
