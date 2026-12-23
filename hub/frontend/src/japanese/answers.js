// Grading rules for lesson.json items. On the built site the server grades (japanese/backend GradeService, same rules:
// keep the two in step) because lesson.json on R2 has no answers; npm run dev grades here from the full local file.
// An answer per field is:
//   null                       not graded (the book leaves it blank, e.g. "—")
//   "b", "③", "○"              option fields: the option to pick
//   "{悪|わる}い／よくない"      text fields: alternatives split by ／; kanji or its furigana reading both count
//   { any: ["キッチン"], show } text fields: right if the answer contains one of the keywords; `show` is the book's answer
const FURI = /\{([^|{}]+)\|([^{}]+)\}/g;

/** Completion markers from the retired lesson tracker are not learner answers. */
export const answerPicks = (picks) => Object.fromEntries(Object.entries(picks || {}).filter(([k]) => k !== '_done'));
export const completionOnly = (picks) => !!picks && '_done' in picks && Object.keys(answerPicks(picks)).length === 0;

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

/** Same shape as the server's grade: { ok, all, items: [null (example) | [{ right, answer } | null per field]] }. */
export function gradeLocal(sec, picks) {
  let ok = 0, all = 0;
  const items = sec.items.map((it, i) => {
    if (it.example) return null;
    return it.answer.map((a, f) => {
      if (a == null) return null;
      const right = isRight((it.fields ?? sec.fields)[f], a, picks?.[i]?.[f]);
      all++;
      if (right) ok++;
      return { right, answer: shown(a) };
    });
  });
  return { ok, all, items };
}

/** Which fields of an item are graded (lesson.json on R2: "graded"; the full local file: answers that are not null). */
export const graded = (it) => it.graded ?? it.answer.map((a) => a != null);

/** Every graded field has something picked or typed. */
export const filled = (sec, picks) => sec.items.every((it, i) => it.example
  || graded(it).every((g, f) => !g || String(picks?.[i]?.[f] ?? '').trim() !== ''));
