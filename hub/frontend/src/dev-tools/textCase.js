// Letter-case conversions for the "Chữ hoa / thường" tab. Unicode-aware (Vietnamese):
// text is NFC-normalized first, and word / letter tests use \p{L} instead of \w or \b (ASCII only).

const LOCALE = 'vi';
export const upper = (s) => s.toLocaleUpperCase(LOCALE);
export const lower = (s) => s.toLocaleLowerCase(LOCALE);
const nfc = (s) => s.normalize('NFC');

/** Tidy whitespace: one space between words, none before punctuation, one after , ; : ! ? before a letter. */
export function cleanSpaces(text) {
  return nfc(text)
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line
      .replace(/[ \t ]+/g, ' ')
      .replace(/ +([,.;:!?…%)\]}”’»])/g, '$1')
      .replace(/([(\[{“‘«]) +/g, '$1')
      .replace(/([,;:!?])(?=\p{L})/gu, '$1 ')
      .trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Capital letter at the start of each sentence: at the start of the text, of each line
 * (list markers like "- " or "1. " are skipped), and after . ! ? … followed by a space
 * ("3.5" and "TP.HCM" are left alone). keepUpper: do not lowercase the rest first (keeps names, acronyms).
 */
export function sentenceCase(text, keepUpper = false) {
  const s = keepUpper ? nfc(text) : lower(nfc(text));
  return s.replace(/(^|\n|[.!?…]+["'”’)\]»]*[ \t]+)([ \t]*(?:[-*•+]|\d+[.)])?[ \t]*["'“‘(\[«]*)(\p{L})/gu,
    (_, end, lead, ch) => end + lead + upper(ch));
}

/** Capital Letter At The Start Of Every Word. "don't" stays "Don't". */
export function titleCase(text, keepUpper = false) {
  const s = keepUpper ? nfc(text) : lower(nfc(text));
  return s.replace(/(^|[^\p{L}\p{M}\p{N}'’])(\p{L})/gu, (_, before, ch) => before + upper(ch));
}

/** sWAP cASE, letter by letter. */
export function toggleCase(text) {
  let out = '';
  for (const ch of nfc(text)) {
    const u = upper(ch);
    out += ch === u ? lower(ch) : u;
  }
  return out;
}

/** Remove Vietnamese (and other Latin) diacritics: "Đường phố" → "Duong pho". */
export function stripAccents(text) {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFC');
}

/** Words of one line for code identifiers: accents removed, split on non-alphanumerics and camelCase humps. */
export function splitWords(line) {
  return stripAccents(line)
    .replace(/(\p{Ll}|\p{N})(\p{Lu})/gu, '$1 $2')
    .replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2')
    .match(/[\p{L}\p{N}]+/gu) || [];
}

const cap = (w) => upper(w.charAt(0)) + lower(w.slice(1));
/** Applies an identifier style to each line on its own, so a list of names converts line by line. */
const perLine = (fn) => (text) => nfc(text).replace(/\r\n?/g, '\n').split('\n')
  .map((line) => { const w = splitWords(line); return w.length ? fn(w) : ''; }).join('\n');

export const camelCase = perLine((w) => lower(w[0]) + w.slice(1).map(cap).join(''));
export const pascalCase = perLine((w) => w.map(cap).join(''));
export const snakeCase = perLine((w) => w.map(lower).join('_'));
export const constantCase = perLine((w) => w.map(upper).join('_'));
export const kebabCase = perLine((w) => w.map(lower).join('-'));

/** Every conversion, in display order. opts: { keepUpper } */
export const CONVERSIONS = [
  { id: 'upper', group: 'text', name: 'VIẾT HOA', run: (t) => upper(nfc(t)) },
  { id: 'lower', group: 'text', name: 'viết thường', run: (t) => lower(nfc(t)) },
  { id: 'sentence', group: 'text', name: 'Viết hoa đầu câu', run: (t, o) => sentenceCase(t, o.keepUpper) },
  { id: 'title', group: 'text', name: 'Viết Hoa Mỗi Từ', run: (t, o) => titleCase(t, o.keepUpper) },
  { id: 'toggle', group: 'text', name: 'đẢO hOA tHƯỜNG', run: toggleCase },
  { id: 'plain', group: 'text', name: 'Bỏ dấu', run: (t) => stripAccents(nfc(t)) },
  { id: 'camel', group: 'code', name: 'camelCase', run: camelCase },
  { id: 'pascal', group: 'code', name: 'PascalCase', run: pascalCase },
  { id: 'snake', group: 'code', name: 'snake_case', run: snakeCase },
  { id: 'constant', group: 'code', name: 'CONSTANT_CASE', run: constantCase },
  { id: 'kebab', group: 'code', name: 'kebab-case / slug', run: kebabCase },
];

/** Characters (as the user sees them), words and lines. */
export function textStats(text) {
  if (!text) return { chars: 0, words: 0, lines: 0 };
  const t = nfc(text);
  return {
    chars: Array.from(t).length,
    words: (t.match(/[\p{L}\p{M}\p{N}]+(?:['’-][\p{L}\p{M}\p{N}]+)*/gu) || []).length,
    lines: t.split(/\r\n?|\n/).length,
  };
}
