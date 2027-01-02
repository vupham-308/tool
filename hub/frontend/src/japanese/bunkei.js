import { workbookScore } from './gradeFeedback.js';

export function rowAnswers(item, picks) {
  return Array.from({ length: item.fields || 1 }, (_, field) => picks?.[item.label]?.[field] ?? '');
}

function hasAnswers(values) {
  return values.every(value => typeof value === 'string' && value.trim());
}

export function checkedMarks(item, picks, checks) {
  const values = rowAnswers(item, picks);
  const check = checks?.[item.label];
  return hasAnswers(values) && JSON.stringify(values) === JSON.stringify(check?.values) && check.marks?.length
    ? check.marks : null;
}

export function checksFromResult(items, picks, result) {
  return Object.fromEntries(items.flatMap((item, index) => {
    const values = rowAnswers(item, picks);
    const marks = result?.items?.[index];
    return hasAnswers(values) && marks?.length ? [[item.label, { values, marks }]] : [];
  }));
}

export function completedWorkbookResult(items, picks, checks) {
  const marks = items.map(item => checkedMarks(item, picks, checks));
  if (!marks.length || marks.some(row => row === null)) return null;
  const result = { items: marks };
  const { ok, all } = workbookScore(result, {});
  return { ...result, ok, all };
}

export function applyWorkbookRowCheck(items, state, label, marks, previousResult = state.result) {
  const index = items.findIndex(item => item.label === label);
  const picks = state.picks;
  const rowChecks = { ...state.rowChecks, [label]: { values: rowAnswers(items[index], picks), marks } };
  const next = { picks, rowChecks, completed: !!state.completed, checked: !!state.checked, ok: state.ok, all: state.all };
  const result = previousResult?.items?.length === items.length && state.completed
    ? { items: previousResult.items.map((row, i) => i === index ? marks : row) }
    : completedWorkbookResult(items, picks, rowChecks);
  if (!result) return next;
  const { ok, all } = workbookScore(result, {});
  return { ...next, completed: true, checked: true, ok, all, result: { ...result, ok, all } };
}

export function routeFor(hash) {
  const m = /^#work-(2[6-9]|[34]\d|50|r[1-4])(?:-(\d+))?$/.exec(hash);
  return { id: m?.[1] || '26', no: Number(m?.[2]) || 1 };
}

export function snapshotOf(lesson, saved, only) {
  const pages = new Map();
  for (const section of lesson.sections) {
    if (only && section.no !== only) continue;
    for (const block of section.blocks) {
      const entries = pages.get(block.page) || [];
      for (const item of block.items) {
        const row = saved[section.no]?.picks?.[item.label];
        const text = Array.from({ length: item.fields || 1 }, (_, i) => row?.[i]?.trim() || '');
        if (!text.some(Boolean)) continue;
        const slots = item.slots ?? item.partialSlots;
        if (slots?.some(Boolean)) {
          text.forEach((value, f) => {
            if (!value) return;
            const slot = slots[f];
            const label = section.no + '.' + item.label + (text.length > 1 ? ' [' + (f + 1) + ']' : '');
            if (slot) entries.push({ ...slot, section: section.no, item: item.label, text: value,
              mode: 'overlay', align: 'center', fallbackY: item.cut / 415.25, fallbackLabel: label });
            else entries.push({ y: item.cut / 415.25, x: .08, width: .78, section: section.no, item: item.label,
              text: value, prefix: label + '   ' });
          });
          continue;
        }
        entries.push({ y: item.cut / 415.25, x: .08, width: .78, section: section.no, item: item.label,
          text: text.map((s) => s || '＿').join(' ／ '), prefix: section.no + '.' + item.label + '   ' });
      }
      if (entries.length) pages.set(block.page, entries);
    }
  }
  return { course: 'bunkei', lesson: lesson.id, pages: [...pages].map(([n, entries]) => ({ image: 'p' + n + '.jpg', entries })) };
}
