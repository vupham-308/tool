// Text in lesson.json marks furigana as {漢字|かんじ}.
const FURI = /\{([^|{}]+)\|([^{}]+)\}/g;

/** Japanese text with furigana as <ruby>; ruby=false shows the kanji only. */
export function Furi({ text, ruby = true }) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(FURI)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    out.push(ruby
      ? <ruby key={m.index}>{m[1]}<rt>{m[2]}</rt></ruby>
      : m[1]);
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** Plain text without furigana marks. */
export const plain = (text) => text.replace(FURI, '$1');

/** The reading: kana in place of each furigana group. */
export const kana = (text) => text.replace(FURI, '$2');
