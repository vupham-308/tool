import { createContext, useContext, useRef } from 'react';
import { toKana } from 'wanakana';

export const KanaInputMode = createContext(true);

export default function KanaAnswer({ as: Field = 'input', value, onValue, ...props }) {
  const enabled = useContext(KanaInputMode);
  const composing = useRef(false);
  const pendingN = useRef(false);

  function change(event) {
    const input = event.currentTarget;
    const text = input.value;
    const native = event.nativeEvent;
    if (!enabled || composing.current || native.isComposing || native.inputType !== 'insertText') {
      pendingN.current = false;
      onValue(text);
      return;
    }
    const caret = input.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const next = before.replace(/[a-z']+([\s。、.,!?])?$/i, (romaji, delimiter) => {
      const word = delimiter ? romaji.slice(0, -1) : romaji;
      return toKana(word.toLowerCase(), { IMEMode: !delimiter }) + (delimiter || '');
    });
    pendingN.current = next.endsWith('n') && caret === text.length;
    const converted = next + text.slice(caret);
    onValue(converted);
    if (converted !== text && caret !== text.length) {
      requestAnimationFrame(() => {
        if (document.activeElement === input && input.value === converted) {
          input.setSelectionRange(next.length, next.length);
        }
      });
    }
  }

  return <Field lang="ja" autoComplete="off" autoCapitalize="off" spellCheck={false}
    value={value} {...props} onChange={change}
    onCompositionStart={() => { composing.current = true; pendingN.current = false; }}
    onCompositionEnd={(event) => { composing.current = false; onValue(event.currentTarget.value); }}
    onBlur={(event) => {
      if (enabled && pendingN.current) onValue(event.currentTarget.value.replace(/n$/, 'ん'));
      pendingN.current = false;
    }} />;
}
