import { useEffect, useState } from 'react';
import FlashcardsApp from './flashcards/FlashcardsApp.jsx';

// Current tab lives in the #hash: #flashcard | #quiz | #test | #cards | #history | #import
// Old Vietnamese tab ids are still accepted (bookmarks, the Quizlet bookmarklet made by older versions).
const LEGACY_TABS = { hoc: 'quiz', kiemtra: 'test', danhsach: 'cards', lichsu: 'history', nhap: 'import' };
const readTab = () => {
  const t = location.hash.replace(/^#\/?/, '');
  return LEGACY_TABS[t] || t;
};

export default function App() {
  const [tab, setTab] = useState(readTab);

  useEffect(() => {
    const onHash = () => setTab(readTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  return <FlashcardsApp tab={tab} onTab={(t) => { if (readTab() !== t) location.hash = t; }} />;
}
