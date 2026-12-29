import { toHiragana } from 'wanakana';

// Grading rules for lesson.json items. On the built site the server grades (japanese/backend GradeService, same rules:
// keep the two in step) because lesson.json on R2 has no answers; npm run dev grades here from the full local file.
// An answer per field is:
//   null                       not graded (the book leaves it blank, e.g. "—")
//   "b", "③", "○"              option fields: the option to pick
//   text fields: the book's answer (a string or an object with `show`) for comparison only

/** Completion markers from the retired lesson tracker are not learner answers. */
export const answerPicks = (picks) => Object.fromEntries(Object.entries(picks || {})
  .filter(([k]) => k !== '_done' && k !== '_completed'));
export const progressPicks = (picks, completed) =>
  completed ? { ...answerPicks(picks), _completed: true } : answerPicks(picks);
export const savedProgress = (picks) => ({ picks: answerPicks(picks), completed: picks?._completed === true });

/** Reopen the fields with the learner's existing answers and discard the previous feedback. */
export function reopenAnswers(state) {
  const { result, ...saved } = state;
  return { ...saved, picks: answerPicks(state.picks), checked: false, ok: null, all: null };
}
export const completionOnly = (picks) => !!picks && '_done' in picks && Object.keys(answerPicks(picks)).length === 0;

export const isText = (field) => field.type === 'text';

/** The answer as the book prints it. */
export const shown = (answer) => (answer == null ? '—' : typeof answer === 'object' ? answer.show : answer);

const comparisonText = (text) => toHiragana(text.normalize('NFKC'), { passRomaji: true })
  .replace(/\.{2,}|‥/gu, '').replace(/[,、\s]/gu, '').replace(/[。.!?]+$/u, '');
const literal = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Compare against a displayed reference without grading other phrasings. */
export function matchesReference(value, reference) {
  const typed = comparisonText(String(value ?? ''));
  return !!typed && reference.split('／').some((variant) => {
    const parts = comparisonText(variant).split(/(\{[^|{}]+\|[^{}]+\})/g);
    const pattern = parts.map((part, i) => i % 2
      ? `(?:${part.slice(1, -1).split('|').map(literal).join('|')})`
      : literal(part)).join('');
    return new RegExp(`^${pattern}$`, 'u').test(typed);
  });
}

/** Same shape as the server's grade: { ok, all, items: [null (example) | [{ right, answer } | null per field]] }. */
export function gradeLocal(sec, picks) {
  let ok = 0, all = 0;
  const items = sec.items.map((it, i) => {
    if (it.example) return null;
    return it.answer.map((a, f) => {
      if (a == null) return null;
      if (isText((it.fields ?? sec.fields)[f])) return { right: null, answer: shown(a) };
      const right = picks?.[i]?.[f] === a;
      all++;
      if (right) ok++;
      return { right, answer: shown(a) };
    });
  });
  return { ok, all, items };
}

/** Which fields of an item are graded (lesson.json on R2: "graded"; the full local file: answers that are not null). */
export const graded = (it) => it.graded ?? it.answer.map((a) => a != null);

/** Reading and writing reference answers are excluded from the section's score. */
export function choiceCount(sec) {
  if (sec.open) return 0;
  return sec.items.reduce((total, it) => total + (it.example ? 0 : graded(it).filter(
    (hasKey, f) => hasKey && !isText((it.fields ?? sec.fields)[f]),
  ).length), 0);
}

/** Older saved scores may still include text answers. Reuse the option marks when available. */
export function choiceScore(sec, state) {
  const all = choiceCount(sec);
  if (!state?.checked || !all) return null;
  if (state.result) {
    const ok = state.result.reduce((total, marks, i) => total + (marks?.filter(
      (mark, f) => mark?.right === true && !isText((sec.items[i]?.fields ?? sec.fields)[f]),
    ).length ?? 0), 0);
    return { ok, all };
  }
  return state.all === all ? { ok: state.ok, all } : null;
}

/** Every graded field has something picked or typed. */
export const filled = (sec, picks) => sec.items.every((it, i) => it.example
  || graded(it).every((g, f) => !g || String(picks?.[i]?.[f] ?? '').trim() !== ''));
