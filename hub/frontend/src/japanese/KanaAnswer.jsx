import { createContext, useContext, useRef } from 'react';
import { toKana } from 'wanakana';

export const KanaInputMode = createContext(true);

const ROMAN_RUN = /[\p{Script=Latin}\p{M}']+/gu;

function convert(text, composingTail) {
  return text.replace(ROMAN_RUN, (word, offset) => {
    if (!/^[a-z']+$/i.test(word)) return word;
    const pending = composingTail && offset + word.length === text.length;
    return toKana(word.toLowerCase(), { IMEMode: pending });
  });
}

export default function KanaAnswer({ as: Field = 'input', value, onValue, ...props }) {
  const enabled = useContext(KanaInputMode);
  const composing = useRef(false);

  function publish(input, { whole = false, commit = false } = {}) {
    const text = input.value;
    const caret = input.selectionStart ?? text.length;
    const next = convert(text.slice(0, caret), !commit);
    const suffix = text.slice(caret);
    const converted = whole ? convert(text, !commit) : next + suffix;
    if (converted !== value) onValue(converted);
    if (converted !== text && caret !== text.length) {
      requestAnimationFrame(() => {
        if (document.activeElement === input && input.value === converted) {
          const position = Math.min(next.length, converted.length);
          input.setSelectionRange(position, position);
        }
      });
    }
  }

  function change(event) {
    const native = event.nativeEvent;
    if (!enabled || composing.current || native.isComposing || native.inputType?.startsWith('delete')
        || native.inputType?.startsWith('history')) {
      onValue(event.currentTarget.value);
      return;
    }
    publish(event.currentTarget);
  }

  return <Field lang="ja" autoComplete="off" autoCapitalize="off" spellCheck={false}
    value={value} {...props} onChange={change}
    onFocus={(event) => { if (enabled) publish(event.currentTarget, { whole: true }); }}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={(event) => {
      composing.current = false;
      if (enabled) publish(event.currentTarget);
      else onValue(event.currentTarget.value);
    }}
    onBlur={(event) => {
      if (enabled && !composing.current) publish(event.currentTarget, { whole: true, commit: true });
    }} />;
}
