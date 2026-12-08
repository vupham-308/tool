import { useEffect, useRef, useState } from 'react';

/** ⚙ button with a popover of settings; closes on a click outside it or Esc. */
export function SettingsMenu({ label, id, children }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);
  return (
    <span className="settings-wrap" ref={ref}>
      <button className={'icon-btn' + (open ? ' on' : '')} type="button" aria-expanded={open} aria-controls={id} title={label}
        onClick={() => setOpen(!open)}>
        <svg viewBox="0 0 24 24" width="17" height="17" aria-hidden="true"><path fill="currentColor" d="M19.4 13a7.5 7.5 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.6 7.6 0 0 0-1.7-1L15 3.3h-4l-.4 2.6a7.6 7.6 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.5 7.5 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.6 7.6 0 0 0 1.7 1l.4 2.6h4l.4-2.6a7.6 7.6 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z" transform="translate(-1 0)"/></svg>
        <span className="sr">{label}</span>
      </button>
      {open && <div className="learn-settings" id={id} role="dialog" aria-label={label}>{children}</div>}
    </span>
  );
}

/** On / off row of a settings popover. */
export function Switch({ label, hint, on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="set-row switch-row" onClick={onChange}>
      <span className="set-text"><span className="set-lbl">{label}</span>{hint && <span className="set-hint">{hint}</span>}</span>
      <span className="switch" aria-hidden="true"><i /></span>
    </button>
  );
}

/** A row with one choice out of a few (choices: [[value, label], ...]). */
export function Choice({ label, hint, value, choices, onChange }) {
  return (
    <div className="set-row col">
      <span className="set-lbl">{label}</span>
      <span className="seg">
        {choices.map(([v, text]) => (
          <button key={String(v)} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{text}</button>
        ))}
      </span>
      {hint && <span className="set-hint">{hint}</span>}
    </div>
  );
}
