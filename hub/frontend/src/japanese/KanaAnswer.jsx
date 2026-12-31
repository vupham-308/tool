import { createContext, useContext, useLayoutEffect, useRef, useState } from 'react';
import { toKana, toKatakana } from 'wanakana';
import { AnswerMic, useDictation } from './Dictation.jsx';

export const KanaInputMode = createContext(true);

const ROMAN_RUN = /[\p{Script=Latin}\p{M}']+/gu;

function adjacentAnswer(input, backwards) {
  const group = input.closest('[data-kana-answer-group]');
  if (!group) return null;
  const fields = [...group.querySelectorAll('[data-kana-answer]:enabled:not([readonly])')]
    .filter((field) => field.getClientRects().length > 0);
  const index = fields.indexOf(input);
  return index < 0 ? null : fields[index + (backwards ? -1 : 1)];
}

function convert(text, composingTail) {
  return text.replace(ROMAN_RUN, (word, offset) => {
    if (!/^[a-z']+$/i.test(word)) return word;
    const pending = composingTail && offset + word.length === text.length;
    return toKana(word.toLowerCase(), { IMEMode: pending });
  }).replace(/([\p{Script=Hiragana}\p{Script=Katakana}])[-－ｰ]/gu, '$1ー')
    .replace(/[.．]/g, '。').replace(/[,，]/g, '、');
}

export default function KanaAnswer({ as: Field = 'input', value, onValue, ...props }) {
  const enabled = useContext(KanaInputMode);
  const dictation = useDictation();
  const inputRef = useRef(null);
  const menuRef = useRef(null);
  const previewRef = useRef(null);
  const composition = useRef(null);
  const [candidate, setCandidate] = useState(null);

  const hira = candidate && convert(candidate.text, false);
  const show = enabled && !!hira && /^[\p{Script=Hiragana}ー]+$/u.test(hira);
  const kata = show ? toKatakana(hira) : '';
  const choice = candidate?.katakana ? kata : hira;
  const nativePreview = enabled && candidate?.preview && hira !== candidate.text;
  const activeRange = enabled && candidate && !candidate.preview && candidate.end <= value.length;
  const preview = nativePreview || (activeRange && candidate.katakana && show);
  const hasLayer = nativePreview || activeRange;

  useLayoutEffect(() => {
    const layer = previewRef.current;
    if (!layer) return;
    const input = inputRef.current;
    const style = getComputedStyle(input);
    Object.assign(layer.style, {
      inset: `${style.borderTopWidth} ${style.borderRightWidth} ${style.borderBottomWidth} ${style.borderLeftWidth}`,
      padding: style.padding,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontStyle: style.fontStyle,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      wordSpacing: style.wordSpacing,
      textAlign: style.textAlign,
      whiteSpace: Field === 'textarea' ? 'pre-wrap' : 'pre',
    });
    layer.scrollLeft = input.scrollLeft;
    layer.scrollTop = input.scrollTop;
  }, [Field, candidate, value]);

  // Keep the menu within the viewport, including when an inline blank is near the right edge.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    menu.style.marginLeft = '';
    const overflow = menu.getBoundingClientRect().right - document.documentElement.clientWidth + 8;
    if (overflow > 0) menu.style.marginLeft = `-${overflow}px`;
  }, [hira, show]);

  function publish(input, { whole = false, commit = false, start } = {}) {
    const text = input.value;
    const caret = input.selectionStart ?? text.length;
    const prefix = text.slice(0, caret);
    const trailing = prefix.match(/[\p{Script=Latin}\p{M}']+(?:[-－ーｰ][\p{Script=Latin}\p{M}']+)*[-－ーｰ]?$/u);
    const romaji = trailing && /^[a-z']+(?:[-－ーｰ][a-z']+)*[-－ーｰ]?$/i.test(trailing[0]);
    const previous = candidate && !candidate.preview && candidate.end < caret
      && prefix.slice(0, candidate.end) === value.slice(0, candidate.end);
    // If the preceding kana was already committed, resume from the mora being lengthened.
    const lengthenedMora = prefix.match(/[\p{Script=Hiragana}\p{Script=Katakana}][ぁぃぅぇぉゃゅょァィゥェォャュョ]?[-－ーｰ]$/u);
    const from = start ?? (previous ? candidate.start : trailing?.index ?? lengthenedMora?.index);
    const head = from != null ? prefix.slice(0, from) : prefix;
    const convertedHead = convert(head, false);
    let segment = from != null ? prefix.slice(from) : '';
    // Show ん provisionally, but keep the pending n so the next vowel can still form な, に, etc.
    if (previous && candidate.text.endsWith('n') && !whole && !commit) {
      const boundary = candidate.end - from;
      if (segment[boundary - 1] === 'ん') {
        segment = segment.slice(0, boundary - 1) + 'n' + segment.slice(boundary);
      }
    }
    const tail = convert(segment, !commit);
    const displayedTail = romaji ? tail.replace(/n$/, 'ん') : tail;
    const next = convertedHead + displayedTail;
    const suffix = text.slice(caret);
    const converted = whole ? convert(text, false) : next + suffix;
    // A long-vowel mark continues the same candidate, including its selected script.
    const continuedByLongMark = !!lengthenedMora && tail.endsWith('ー');
    if (!whole && !commit && (romaji || continuedByLongMark) && tail) {
      setCandidate({ start: convertedHead.length, end: next.length, text: tail, katakana: previous && candidate.katakana });
    } else setCandidate(null);
    update(input, converted, next.length);
  }

  function update(input, converted, caret) {
    if (converted !== value) onValue(converted);
    if (converted !== input.value && caret < converted.length) {
      requestAnimationFrame(() => {
        if (document.activeElement === input && input.value === converted) {
          input.setSelectionRange(caret, caret);
        }
      });
    }
  }

  function change(event) {
    const native = event.nativeEvent;
    if (composition.current !== null || native.isComposing) {
      onValue(event.currentTarget.value);
      return;
    }
    if (!enabled || native.inputType?.startsWith('delete')
        || native.inputType?.startsWith('history')) {
      setCandidate(null);
      onValue(event.currentTarget.value);
      return;
    }
    publish(event.currentTarget);
  }

  function accept(replacement) {
    const input = inputRef.current;
    const { start, end } = candidate;
    const text = input.value;
    setCandidate(null);
    update(input, text.slice(0, start) + replacement + text.slice(end), start + replacement.length);
  }

  const field = <span className="jp-kana-field">
    <Field ref={inputRef} lang="ja" autoComplete="off" autoCapitalize="off" spellCheck={false}
      data-kana-answer=""
      data-kana-preview={preview ? '' : undefined}
      data-kana-preview-caret={nativePreview ? '' : undefined}
      value={value} {...props} onChange={change}
      onScroll={(event) => {
        const layer = previewRef.current;
        if (layer) {
          layer.scrollLeft = event.currentTarget.scrollLeft;
          layer.scrollTop = event.currentTarget.scrollTop;
        }
      }}
      onFocus={(event) => { if (enabled) publish(event.currentTarget, { whole: true }); }}
      onClick={() => setCandidate(null)}
      onKeyDown={(event) => {
        const composing = composition.current !== null || event.nativeEvent.isComposing;
        if (event.key === 'Tab' && !event.altKey && !event.ctrlKey && !event.metaKey) {
          if (show && !composing) accept(choice);
          const next = adjacentAnswer(event.currentTarget, event.shiftKey);
          if (next) {
            event.preventDefault();
            next.focus();
          }
          return;
        }
        if (composing || event.altKey || event.ctrlKey || event.metaKey) return;
        const switchKana = event.key === (candidate?.katakana ? 'ArrowLeft' : 'ArrowRight');
        if (show && !event.shiftKey && switchKana) {
          event.preventDefault();
          setCandidate({ ...candidate, katakana: !candidate.katakana });
          return;
        }
        if (show && [' ', 'Enter'].includes(event.key)) {
          event.preventDefault();
          accept(event.key === ' ' ? choice + ' ' : choice);
        } else if (['Escape', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
          setCandidate(null);
        }
      }}
      onCompositionStart={(event) => {
        const input = event.currentTarget;
        const start = input.selectionStart ?? input.value.length;
        composition.current = {
          start,
          candidateStart: candidate?.end === start ? candidate.start : start,
          before: input.value.slice(0, start),
          after: input.value.slice(input.selectionEnd ?? start),
        };
      }}
      onCompositionUpdate={(event) => {
        if (!enabled || !composition.current) return;
        setCandidate({ preview: composition.current, text: event.data });
      }}
      onCompositionEnd={(event) => {
        const start = composition.current?.candidateStart;
        composition.current = null;
        if (enabled) publish(event.currentTarget, { start: start ?? undefined });
        else onValue(event.currentTarget.value);
      }}
      onBlur={(event) => {
        if (show && candidate.katakana && !candidate.preview) {
          accept(choice);
          return;
        }
        if (enabled && composition.current === null) publish(event.currentTarget, { whole: true, commit: true });
        else setCandidate(null);
      }} />
    {hasLayer && <span ref={previewRef} className={'jp-kana-preview' + (preview ? '' : ' jp-kana-underline')} aria-hidden="true">
      {nativePreview ? candidate.preview.before : value.slice(0, candidate.start)}
      <span className="jp-kana-segment">{nativePreview ? hira : preview ? choice : value.slice(candidate.start, candidate.end)}</span>
      {nativePreview && <span className="jp-kana-caret" />}
      {nativePreview ? candidate.preview.after : value.slice(candidate.end)}
    </span>}
    {show && <span ref={menuRef} className="jp-kana-candidates" role="group" aria-label="Gợi ý kana">
      {[['Hiragana', hira], ['Katakana', kata]].map(([label, text], i) => (
        <button key={label} type="button" tabIndex={-1} aria-pressed={!!candidate.katakana === Boolean(i)} disabled={!!candidate.preview}
          onPointerDown={(event) => event.preventDefault()} onClick={() => accept(text)}>
          <span lang="ja">{text}</span><small>{label}</small>
        </button>
      ))}
    </span>}
  </span>;
  if (!dictation || props.readOnly) return field;
  return <span className="jp-dictated-answer">
    {field}
    <AnswerMic value={value} disabled={props.disabled} label={props['aria-label']} onTranscript={(text) => {
      setCandidate(null);
      onValue(text);
      requestAnimationFrame(() => inputRef.current?.focus());
    }} />
  </span>;
}
