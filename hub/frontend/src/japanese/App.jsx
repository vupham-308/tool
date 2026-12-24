import { useEffect, useState } from 'react';
import Choukai, { BOOKS } from './Choukai.jsx';
import Dokkai from './Dokkai.jsx';
import Honsatsu from './Honsatsu.jsx';
import Vocabulary from './Vocabulary.jsx';
import { vocabularyTarget } from './vocabulary.js';
import { spotOf } from './spot.js';
import { KanaInputMode } from './KanaAnswer.jsx';

const KANA_PREF = 'jp-kana-input';

// One part per book: the full textbook (#hon-34-models), listening (#26-1), reading (#doc-26-1),
// and the textbook's listening exercises (#mon-26-1), shared with Honsatsu.
const PARTS = [
  { id: 'honsatsu', name: 'Giáo trình', hash: '#hon-34-models', about: 'Honsatsu: học mẫu câu, hội thoại, luyện tập B/C và bài tập tổng hợp theo từng bài.' },
  { id: 'vocabulary', name: 'Từ vựng', hash: '#vocab-26', about: 'Từ vựng theo từng bài trong sách Bản dịch và Giải thích Ngữ pháp, kèm cách đọc, chữ Hán, nghĩa tiếng Việt và phát âm.' },
  { id: 'choukai', name: 'Nghe hiểu', hash: '', about: 'Choukai Tasuku 25: nghe audio, script chạy theo từng câu, làm bài tập rồi chấm theo đáp án cuối sách.' },
  { id: 'dokkai', name: 'Đọc hiểu', hash: '#doc', about: '初級で読めるトピック25: đọc bài có furigana, bấm từ để xem nghĩa và lưu vào flashcard, làm câu hỏi rồi chấm.' },
  { id: 'mondai', name: 'Nghe giáo trình', hash: '#mon', about: 'Honsatsu, phần 問題: nghe câu hỏi và hội thoại của từng bài, script chạy theo từng câu, trả lời rồi chấm theo đáp án cuối sách.' },
];
// Opened without a hash: go back to the last place (spot.js). Runs before the parts read the hash.
if (!location.hash && spotOf()) history.replaceState(null, '', spotOf());
const partOf = () => (location.hash.startsWith('#vocab') ? 'vocabulary' : location.hash.startsWith('#hon') ? 'honsatsu' : location.hash.startsWith('#doc') ? 'dokkai' : location.hash.startsWith('#mon') ? 'mondai' : 'choukai');

export default function App() {
  const [part, setPart] = useState(partOf);
  const [kanaInput, setKanaInput] = useState(() => {
    try { return localStorage.getItem(KANA_PREF) !== 'off'; } catch { return true; }
  });
  const changeKanaInput = (enabled) => {
    setKanaInput(enabled);
    try { localStorage.setItem(KANA_PREF, enabled ? 'on' : 'off'); } catch { /* storage blocked */ }
  };
  useEffect(() => {
    const on = () => setPart(partOf());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  const go = (p) => {
    if (p.id === part) return;
    history.replaceState(null, '', p.id === 'vocabulary' ? vocabularyTarget(location.hash) : spotOf(p.id) || p.hash || location.pathname + location.search);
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
        {part !== 'vocabulary' && <label className="check jp-kana-switch">
          <input type="checkbox" checked={kanaInput} onChange={(e) => changeKanaInput(e.target.checked)} />
          Gõ romaji thành hiragana
        </label>}
        <KanaInputMode.Provider value={kanaInput}>
          {part === 'honsatsu' ? <Honsatsu />
            : part === 'vocabulary' ? <Vocabulary />
            : part === 'dokkai' ? <Dokkai key="dokkai" />
            : part === 'mondai' ? <Choukai key="mondai" book={BOOKS.mondai} />
            : <Choukai key="choukai" />}
        </KanaInputMode.Provider>
      </main>
    </>
  );
}
