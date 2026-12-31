import { useLayoutEffect, useRef, useState } from 'react';
import KanaAnswer from './KanaAnswer.jsx';
import { useDictation } from './Dictation.jsx';

/** Measure the actual typed glyphs, including Japanese IME text, and cap growth at the sentence width. */
export default function InlineAnswer({ value, minEm, label, disabled, onChange }) {
  const measureRef = useRef(null);
  const micWidth = useDictation() && !disabled ? 44 : 0;
  const [typedWidth, setTypedWidth] = useState(0);
  useLayoutEffect(() => {
    const el = measureRef.current;
    const measure = () => setTypedWidth(Math.ceil(el.getBoundingClientRect().width));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);
  return (
    <span className="hon-inline-answer" style={{ width: `calc(max(${minEm}em, ${typedWidth}px) + ${24 + micWidth}px)` }}>
      <span ref={measureRef} className="hon-answer-measure" aria-hidden="true">
        {value || '\u200b'}
      </span>
      <KanaAnswer
        type="text"
        lang="ja"
        aria-label={label}
        value={value}
        disabled={disabled}
        className="answer"
        onValue={onChange}
      />
    </span>
  );
}
