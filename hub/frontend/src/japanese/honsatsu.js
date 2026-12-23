// Content stays in japanese/data/honsatsu locally and on private R2 in production.
// Numeric section ids are permanent API keys; slugs are readable navigation targets.
export const HON_TABS = [
  { id: 'models', label: 'Mẫu câu' },
  { id: 'dialogue', label: 'Hội thoại' },
  { id: 'practice', label: 'Luyện tập' },
  { id: 'exercises', label: 'Bài tập' },
];

export function honRoute(hash, sections = []) {
  const match = /^#hon-(\d+)-([a-z0-9]+)$/.exec(hash);
  const lesson = match?.[1] || '34';
  const legacy = { overview: 'models', a1: 'b1', a2: 'b3', a3: 'b5', a4: 'b6' };
  const target = match?.[2] || 'models';
  const slug = legacy[target] || target;
  const unit = sections.find((s) => s.slug === slug) || sections.find((s) => s.slug === 'models');
  return { lesson, slug: unit?.slug || 'models', tab: unit?.tab || 'models', unit };
}

// Also filter older cached lesson files, without deleting any saved answers or reassigning their API ids.
export const honSections = (sections) => sections.filter((s) => s.kind !== 'builder');

export function honAssets(sections) {
  return [
    ...new Set(
      sections
        .flatMap((s) => [
          s.image,
          s.exampleImage,
          s.track && `${s.track}.mp3`,
          ...(s.images || []),
          ...(s.items || []).map((it) => it.image),
        ])
        .filter(Boolean),
    ),
  ];
}

export function honUnitNav(sections, route) {
  const units = sections.filter(
    (s) => s.tab === route.tab && (route.tab !== 'practice' || s.slug[0] === route.unit.slug[0]),
  );
  if (route.tab !== 'exercises') return units;
  return units
    .filter((s) => !(s.course === 'mondai' && s.no === 2))
    .map((s) =>
      s.course === 'mondai' ? { ...s, label: 'Nghe 1–2', short: 'CD26 · CD27', listeningGroup: true } : s,
    );
}

export const unitKey = (unit) => `${unit.course || 'honsatsu'}:${unit.no}`;
export const stateOf = (unit, saved) =>
  saved[unit.course || 'honsatsu']?.[unit.no] || { picks: {}, checked: false };

export function unitDone(unit, state) {
  if (unit.open || ['models', 'dialogue', 'builder', 'roleplay'].includes(unit.kind))
    return state.picks?._done?.[0] === true;
  return !!state.checked && state.all > 0;
}

export function summaryOf(sections, saved) {
  return sections.reduce(
    (out, unit) => {
      const state = stateOf(unit, saved);
      if (unitDone(unit, state)) out.done++;
      // Self assessment is deliberately excluded from the objective score.
      if (
        unitDone(unit, state) &&
        !unit.open &&
        !['models', 'dialogue', 'builder', 'roleplay'].includes(unit.kind)
      ) {
        out.ok += state.ok || 0;
        out.all += state.all || 0;
      }
      return out;
    },
    { done: 0, total: sections.length, ok: 0, all: 0 },
  );
}

// A visible field edit invalidates a grade and a previous self assessment.
export function editPick(state, item, field, value) {
  const { _done, ...picks } = state.picks || {};
  return {
    picks: { ...picks, [item]: { ...picks[item], [field]: value } },
    checked: false,
    ok: null,
    all: null,
  };
}
