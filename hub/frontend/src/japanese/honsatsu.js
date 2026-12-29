// Content stays in japanese/data/honsatsu locally and on private R2 in production.
// Numeric section ids are permanent API keys; slugs are readable navigation targets.
import { studyHash } from './spot.js';

export const HON_TABS = [
  { id: 'models', label: 'Mẫu câu' },
  { id: 'dialogue', label: 'Hội thoại' },
  { id: 'practice', label: 'Luyện tập' },
  { id: 'exercises', label: 'Bài tập' },
];

export function honRoute(hash, sections = []) {
  const match = /^#hon-(\d+)-([a-z0-9]+)$/.exec(studyHash(hash));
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
          ...(s.sourceImages || []),
          ...(s.variants || []).map((variant) => variant.image),
          ...(s.items || []).flatMap((it) => [it.image, it.promptImage]),
        ])
        .filter(Boolean),
    ),
  ];
}

export function honUnitNav(sections, route) {
  const units = sections.filter(
    (s) => s.tab === route.tab && (route.tab !== 'practice' || s.slug[0] === route.unit.slug[0]),
  );
  return units.map((s) => (s.course === 'mondai' ? { ...s, label: `Bài ${s.no}` } : s));
}

export const unitKey = (unit) => `${unit.course || 'honsatsu'}:${unit.no}`;
export const stateOf = (unit, saved) =>
  saved[unit.course || 'honsatsu']?.[unit.no] || { picks: {}, checked: false };

// Changing an answer invalidates its previous grade and drops legacy completion metadata.
export function editPick(state, item, field, value) {
  const { _done, ...picks } = state.picks || {};
  return {
    picks: { ...picks, [item]: { ...picks[item], [field]: value } },
    checked: false,
    ok: null,
    all: null,
  };
}
