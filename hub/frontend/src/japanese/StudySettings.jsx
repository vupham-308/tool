import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

const Settings = createContext(null);

export function StudySettings({ tabs, part, kanaInput, changeKanaInput, children }) {
  const menu = useRef(null);
  const trigger = useRef(null);
  const [items, setItems] = useState(null);
  const show = part !== 'vocabulary';
  const close = () => {
    if (!menu.current?.open) return;
    menu.current.open = false;
    trigger.current.focus();
  };

  useEffect(() => {
    if (!show) return;
    const dismiss = (event) => {
      if (menu.current?.open && !menu.current.contains(event.target)) menu.current.open = false;
    };
    const escape = (event) => {
      if (event.key === 'Escape' && menu.current?.open && !event.defaultPrevented) {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [show]);

  return <Settings.Provider value={{ items, close }}>
    <div className="jp-study-nav">
      {tabs}
      {show && <details className="jp-study-settings" key={part} ref={menu}>
        <summary className="btn ghost" ref={trigger} aria-label="Cài đặt" title="Cài đặt">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M10 3h4l.5 2.3 1.6.9 2.2-.7 2 3.5-1.7 1.6v1.8l1.7 1.6-2 3.5-2.2-.7-1.6.9L14 20h-4l-.5-2.3-1.6-.9-2.2.7-2-3.5 1.7-1.6v-1.8L3.7 9l2-3.5 2.2.7 1.6-.9z" />
            <circle cx="12" cy="11.5" r="3" />
          </svg>
        </summary>
        <div className="jp-settings-panel">
          <label className="check">
            <input type="checkbox" checked={kanaInput} onChange={(event) => changeKanaInput(event.target.checked)} />
            Gõ romaji thành hiragana
          </label>
          <div className="jp-settings-items" ref={setItems} />
        </div>
      </details>}
    </div>
    {children}
  </Settings.Provider>;
}

export function SettingsItems({ children }) {
  const settings = useContext(Settings);
  return settings?.items ? createPortal(children, settings.items) : null;
}

export function SettingsExport({ onClick }) {
  const settings = useContext(Settings);
  return <button type="button" className="btn ghost" onClick={() => {
    settings.close();
    onClick();
  }}>Xuất bài làm</button>;
}
