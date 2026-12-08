// Grading for lesson.json items.
// An answer per field is:
//   null                       not graded (the book leaves it blank, e.g. "—")
//   "b", "③", "○"              option fields: the option to pick
//   "{悪|わる}い／よくない"      text fields: alternatives split by ／; kanji or its furigana reading both count
//   { any: ["キッチン"], show } text fields: right if the answer contains one of the keywords; `show` is the book's answer
const FURI = /\{([^|{}]+)\|([^{}]+)\}/g;

/** Compare-friendly: full-width → half-width, katakana → hiragana, no spaces / punctuation. */
export function norm(s) {
  return String(s ?? '').normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s。、，．,.!?！？「」『』()（）・…~〜]/g, '');
}

/** The kanji form and the reading form of a text with {漢字|かな} marks. */
const forms = (t) => [norm(t.replace(FURI, '$1')), norm(t.replace(FURI, '$2'))];

export const isText = (field) => field.type === 'text';

export function isRight(field, answer, value) {
  if (answer == null) return true;
  if (!isText(field)) return value === answer;
  const v = norm(value);
  if (!v) return false;
  if (typeof answer === 'object') return answer.any.some((k) => forms(k).some((f) => v.includes(f)));
  return answer.split('／').some((alt) => forms(alt).includes(v));
}

/** The answer as the book prints it. */
export const shown = (answer) => (answer == null ? '—' : typeof answer === 'object' ? answer.show : answer);

export function score(sec, picks) {
  let ok = 0, all = 0;
  sec.items.forEach((it, i) => {
    if (it.example) return;
    it.answer.forEach((a, f) => {
      if (a == null) return;
      all++;
      if (isRight((it.fields ?? sec.fields)[f], a, picks?.[i]?.[f])) ok++;
    });
  });
  return { ok, all };
}

/** Every graded field has something picked or typed. */
export const filled = (sec, picks) => sec.items.every((it, i) => it.example
  || it.answer.every((a, f) => a == null || String(picks?.[i]?.[f] ?? '').trim() !== ''));
