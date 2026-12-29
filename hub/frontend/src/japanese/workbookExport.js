import { matchesReference } from './answers.js';

// Build a read-only export from actual saved fields, never from grading results or answer keys.
export const exportScopes = { practice: 'Luyện B', exercises: 'Bài tập', all: 'Luyện B và Bài tập' };
const valueOf = (value) => typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '';
export const hasWrittenValue = (value) => valueOf(value).trim().length > 0;
const slotItemKey = (slot) => `${slot.course || 'honsatsu'}:${slot.section}:${slot.item}`;

export function workbookSnapshot(lesson, saved, scope = 'all', mondai = null) {
  if (!Object.hasOwn(exportScopes, scope)) throw new Error('Phạm vi xuất không hợp lệ.');
  const sections = [];
  for (const unit of lesson.sections) {
    if (!['practice', 'exercises'].includes(unit.tab) || (scope !== 'all' && scope !== unit.tab)) continue;
    if (unit.kind === 'roleplay') continue;
    const source = unit.course === 'mondai' ? mondai?.sections.find((s) => s.no === unit.no) : unit;
    const state = saved[unit.course || 'honsatsu']?.[unit.no];
    if (!state?.picks || !source) continue;
    const items = [];
      source.items.forEach((item, i) => {
        if (item.example) return;
        const specs = item.fields || source.fields || [];
        const fields = specs.map((spec, f) => ({ label: spec.label || (specs.length > 1 ? `Ô ${f + 1}` : ''),
          value: valueOf(state.picks[i]?.[f]), options: spec.options || [] }));
        if (!fields.some((f) => hasWrittenValue(f.value))) return;
        const questionLines = unit.course === 'mondai' ? (source.script || []).filter((line) =>
          line.part === item.part && (unit.no === 1 || line.sp === '★')).map((line) => line.t).join('\n') : '';
        items.push({ index: i, number: item.part || `${i + 1})`, prompt: item.prompt || questionLines,
          image: item.image, fields });
      });
    if (items.length) sections.push({ key: `${unit.course || 'honsatsu'}:${unit.no}`, label: unit.label, title: unit.title, tab: unit.tab, course: unit.course || 'honsatsu',
      page: unit.page, instructionJa: source.question || unit.instructionJa || '', instruction: unit.instruction || '',
      example: source.example || '', exampleImage: source.exampleImage, image: source.image,
      images: source.images || [], passage: source.passage || '', items });
  }
  const empty = sections.length === 0;
  const pages = (lesson.workbook?.pages || []).filter((layout) => scope === 'all' || layout.tab === scope).map((layout) => {
    const entries = [];
    const itemEnds = new Map();
    for (const slot of layout.slots) {
      const key = slotItemKey(slot);
      itemEnds.set(key, Math.max(itemEnds.get(key) ?? 0, slot.y));
    }
    for (const slot of layout.slots) {
      const section = sections.find((s) => s.key === `${slot.course || 'honsatsu'}:${slot.section}`);
      const item = section?.items.find((it) => it.index === slot.item);
      if (!item) {
        if (empty) entries.push({ ...slot, text: '' });
        continue;
      }
      const fields = slot.field != null ? [item.fields[slot.field]].filter(Boolean) : item.fields;
      if (!fields.some((f) => hasWrittenValue(f.value))) continue;
      const text = fields.map((f) => f.value).join(' ／ ');
      const choiceIndex = slot.choiceLabels
        ? slot.choiceLabels.findIndex((label) => matchesReference(text, label))
        : fields[0].options.indexOf(text);
      const choice = slot.choiceAreas?.[choiceIndex];
      if (choice) entries.push({ ...slot, text, choice });
      else if (slot.mode === 'overlay') {
        entries.push({ ...slot, text, fallbackY: itemEnds.get(slotItemKey(slot)),
          fallbackLabel: slot.field != null && item.fields.length > 1 ? `Ô ${slot.field + 1}` : '' });
      } else entries.push({ ...slot, text });
    }
    return { image: layout.image, page: layout.page, tab: layout.tab, entries };
  }).filter((page) => empty || page.entries.length || (page.tab === 'practice' && sections.some((s) => s.tab === 'practice')));
  return { lesson: lesson.id, title: lesson.title, scope, scopeLabel: exportScopes[scope], sections, pages,
    itemCount: sections.reduce((sum, s) => sum + s.items.length, 0),
    answerCount: sections.reduce((sum, s) => sum + s.items.reduce((count, it) => count + it.fields.filter((f) => hasWrittenValue(f.value)).length, 0), 0) };
}

export function workbookAssets(snapshot) {
  return [...new Set(snapshot.pages.map((page) => `honsatsu/${snapshot.lesson}/${page.image}`))];
}
