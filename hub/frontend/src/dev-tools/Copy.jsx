import { useEffect, useRef, useState } from 'react';

/** Copy button that says "Đã chép" for a moment. */
export default function Copy({ text, label = 'Sao chép', className = 'btn ghost small' }) {
  const [done, setDone] = useState(false);
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setDone(false), 1400);
    } catch { /* clipboard blocked: the text is still selectable */ }
  };
  return <button type="button" className={className} disabled={!text} onClick={copy}>{done ? 'Đã chép ✓' : label}</button>;
}
