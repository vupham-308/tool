import { useEffect, useState } from 'react';
import Choukai from './Choukai.jsx';
import Dokkai from './Dokkai.jsx';
import Honsatsu from './Honsatsu.jsx';
import Bunkei from './Bunkei.jsx';
import Vocabulary from './Vocabulary.jsx';
import { saveSpot, spotOf, studyHash, tabSpot } from './spot.js';
import { KanaInputMode } from './KanaAnswer.jsx';

const KANA_PREF = 'jp-kana-input';

const PARTS = [
  { id: 'honsatsu', name: 'Giáo trình', hash: '#hon-34-models', about: 'Honsatsu: học mẫu câu, hội thoại, luyện tập B/C và bài tập tổng hợp theo từng bài.' },
  { id: 'bunkei', name: 'Sách bài tập', hash: '#work-26-1', about: 'Làm bài theo từng mục, đối chiếu đáp án và xuất bài làm theo trang sách.' },
  { id: 'vocabulary', name: 'Từ vựng', hash: '#vocab-26', about: 'Từ vựng theo từng bài trong sách Bản dịch và Giải thích Ngữ pháp, kèm cách đọc, chữ Hán, nghĩa tiếng Việt và phát âm.' },
  { id: 'choukai', name: 'Nghe hiểu', hash: '', about: 'Choukai Tasuku 25: nghe audio, script chạy theo từng câu, làm bài tập rồi chấm theo đáp án cuối sách.' },
  { id: 'dokkai', name: 'Đọc hiểu', hash: '#doc', about: '初級で読めるトピック25: đọc bài có furigana, bấm từ để xem nghĩa và lưu vào flashcard, làm câu hỏi rồi chấm.' },
];
// Opened without a hash: go back to the last place (spot.js). Runs before the parts read the hash.
if (!location.hash && spotOf()) history.replaceState(null, '', spotOf());
function partOf() {
  const hash = studyHash(location.hash);
  if (hash !== location.hash) history.replaceState(null, '', hash);
  if (hash.startsWith('#vocab')) return 'vocabulary';
  if (hash.startsWith('#work')) return 'bunkei';
  if (hash.startsWith('#hon')) return 'honsatsu';
  if (hash.startsWith('#doc')) return 'dokkai';
  return 'choukai';
}

export default function App() {
  const [part, setPart] = useState(partOf);
  const [audioError, setAudioError] = useState(false);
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
  useEffect(() => {
    const onError = () => setAudioError(true);
    window.addEventListener('jp-alpha-error', onError);
    return () => window.removeEventListener('jp-alpha-error', onError);
  }, []);
  const go = (p) => {
    if (p.id === part) return;
    const target = tabSpot(p.id, location.hash) || p.hash;
    history.replaceState(null, '', target || location.pathname + location.search);
    saveSpot(p.id, target);
    setPart(p.id);
  };
  const now = PARTS.find((p) => p.id === part);

  return (
    <>
      <tb-topbar current="jp" home="../" auth-url="/user-service" />
      <main className="tb-page wrap">
        {audioError && <div className="note" role="alert">Chưa phát được giọng Alpha. <button type="button" className="btn small ghost"
          onClick={() => setAudioError(false)}>Đóng</button></div>}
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
            : part === 'bunkei' ? <Bunkei />
            : part === 'vocabulary' ? <Vocabulary />
            : part === 'dokkai' ? <Dokkai key="dokkai" />
            : <Choukai />}
        </KanaInputMode.Provider>
      </main>
    </>
  );
}
