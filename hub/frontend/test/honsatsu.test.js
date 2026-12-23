import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import {
  editPick,
  HON_TABS,
  honAssets,
  honRoute,
  honSections,
  honUnitNav,
  stateOf,
  summaryOf,
  unitDone,
  unitKey,
} from '../src/japanese/honsatsu.js';
import { gradeLocal, isRight } from '../src/japanese/answers.js';

const sections = [
  { no: 3, slug: 'models', tab: 'models', kind: 'models' },
  { no: 11, slug: 'a1', tab: 'practice', kind: 'builder' },
  { no: 21, slug: 'b1', tab: 'practice', kind: 'task' },
  { no: 31, slug: 'c1', tab: 'practice', kind: 'roleplay' },
  { no: 1, slug: 'm1', tab: 'exercises', kind: 'listening', course: 'mondai', open: true },
  { no: 2, slug: 'm2', tab: 'exercises', kind: 'listening', course: 'mondai' },
  { no: 48, slug: 'm8', tab: 'exercises', kind: 'task', open: true },
];
const done = { picks: { _done: { 0: true } }, checked: false };

test('removed pages redirect to retained sections, without exposing Overview or practice A', () => {
  const route = honRoute('#hon-34-b1', sections);
  assert.equal(route.lesson, '34');
  assert.equal(route.tab, 'practice');
  assert.equal(route.unit.no, 21);
  assert.equal(honRoute('#hon-34-nope', sections).slug, 'models');
  assert.equal(honRoute('#mon-34-1', sections).slug, 'models');
  assert.equal(honRoute('#hon-99-overview', sections).lesson, '99');
  assert.equal(honRoute('#hon-34-overview', sections).slug, 'models');
  assert.equal(honRoute('#hon-34-a1', sections).slug, 'b1');
  assert.deepEqual(
    HON_TABS.map((s) => s.id),
    ['models', 'dialogue', 'practice', 'exercises'],
  );
  assert.deepEqual(
    honSections(sections).map((s) => s.no),
    [3, 21, 31, 1, 2, 48],
  );
});

test('Mondai references retain a separate identity and read the existing progress', () => {
  const saved = { honsatsu: { 1: { picks: { old: true } } }, mondai: { 1: done } };
  assert.equal(unitKey(sections[4]), 'mondai:1');
  assert.equal(stateOf(sections[4], saved), done);
  assert.deepEqual(stateOf(sections[2], saved), { picks: {}, checked: false });
});

test('self assessment never contributes a fabricated objective score', () => {
  const saved = {
    honsatsu: { 3: done, 21: { checked: true, ok: 2, all: 3 }, 48: { ...done, ok: 99, all: 99 } },
    mondai: { 1: done, 2: { checked: true, ok: 4, all: 5 } },
  };
  assert.deepEqual(summaryOf(sections, saved), { done: 5, total: 7, ok: 6, all: 8 });
  assert.equal(unitDone(sections[4], { checked: true, all: 4, ok: 4 }), false);
  assert.equal(unitDone(sections[2], { checked: true, all: 0, ok: 0 }), false);
});

test('Mondai navigation uses one listening entry and retains the original two-section selector inside it', () => {
  const nav = honUnitNav(sections, honRoute('#hon-34-m2', sections));
  assert.deepEqual(
    nav.map((s) => s.slug),
    ['m1', 'm8'],
  );
  assert.equal(nav[0].listeningGroup, true);
  assert.equal(nav[0].label, 'Nghe 1–2');
  assert.equal(sections[4].label, undefined); // navigation does not mutate source sections
});

test('media signing includes individual question and example images, with duplicates removed', () => {
  const files = honAssets([
    { image: 'shared.jpg', exampleImage: 'ex.jpg', items: [{ image: 'q1.jpg' }, { image: 'q2.jpg' }] },
    { track: 'CD25', image: 'shared.jpg', items: [] },
  ]);
  assert.deepEqual(files, ['shared.jpg', 'ex.jpg', 'q1.jpg', 'q2.jpg', 'CD25.mp3']);
});

test('changing an answer invalidates a check/self assessment and preserves unrelated inputs', () => {
  const original = {
    ...done,
    at: 1,
    checked: true,
    ok: 1,
    all: 1,
    result: [],
    picks: { ...done.picks, 0: { 0: 'old', 1: 'keep' } },
  };
  assert.deepEqual(editPick(original, 0, 0, 'new'), {
    picks: { 0: { 0: 'new', 1: 'keep' } },
    checked: false,
    ok: null,
    all: null,
  });
  assert.equal(original.picks[0][0], 'old');
});

test('multi-field Japanese transformations accept readings and punctuation; open answers stay ungraded', () => {
  const sec = {
    fields: [{ type: 'text' }, { type: 'text' }],
    items: [
      { answer: ['{音楽|おんがく}を{聞|き}きます。', '{図書館|としょかん}／{公園|こうえん}'] },
      { answer: [null, null] },
    ],
  };
  const result = gradeLocal(sec, { 0: { 0: 'おんがくをききます', 1: '公園。' }, _done: { 0: true } });
  assert.equal(result.ok, 2);
  assert.equal(result.all, 2);
  assert.deepEqual(result.items[1], [null, null]);
  assert.equal(isRight(sec.fields[0], sec.items[0].answer[0], '別の答え'), false);
});

// Proprietary content is intentionally absent from a fresh checkout. When installed locally, exercise every key
// against the same grader the development page uses, so bad field alignment/option keys cannot go unnoticed.
const path = new URL('../japanese/data/honsatsu/34/lesson.json', import.meta.url);
test(
  'installed lesson: complete unit coverage and every closed answer can earn full marks',
  { skip: !existsSync(path) },
  () => {
    const lesson = JSON.parse(readFileSync(path, 'utf8'));
    assert.equal(lesson.sections.length, 19);
    assert.equal(new Set(lesson.sections.map((s) => s.no)).size, 19);
    assert.equal(
      lesson.sections.some((s) => s.kind === 'builder'),
      false,
    );
    assert.equal(lesson.sections.find((s) => s.slug === 'models').examples, undefined);
    assert.equal(
      lesson.sections.reduce((n, s) => n + s.items.length, 0),
      48,
    );
    for (const prefix of ['b', 'c', 'm']) {
      const count = { b: 6, c: 3, m: 8 }[prefix];
      for (let n = 1; n <= count; n++) assert.ok(lesson.sections.some((s) => s.slug === `${prefix}${n}`));
    }
    for (const s of lesson.sections.filter((s) => s.kind === 'task' && !s.open)) {
      const picks = Object.fromEntries(
        s.items.map((it, i) => [
          i,
          Object.fromEntries(
            it.answer.map((a, f) => {
              const answer = a.split('／')[0].replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1');
              return [f, (it.fields || s.fields)[f].options ? a : answer];
            }),
          ),
        ]),
      );
      const result = gradeLocal(s, picks);
      assert.ok(result.all > 0, s.slug);
      assert.equal(result.ok, result.all, s.slug);
    }
  },
);

test(
  'installed lesson: every picture question has its exact separate panel, including the skipped example in Mondai 7',
  { skip: !existsSync(path) },
  () => {
    const lesson = JSON.parse(readFileSync(path, 'utf8'));
    let panels = 0;
    for (const slug of ['b2', 'b5', 'b6', 'm3', 'm4', 'm7']) {
      const unit = lesson.sections.find((s) => s.slug === slug);
      assert.equal(unit.image, undefined, slug);
      assert.equal(unit.exampleImage, `${slug}-example.jpg`);
      unit.items.forEach((item, index) => {
        const n = slug === 'm7' ? [1, 3, 4, 5][index] : index + 1;
        assert.equal(item.image, `${slug}-${String(n).padStart(2, '0')}.jpg`);
        assert.ok(
          existsSync(new URL(`../japanese/data/honsatsu/34/${item.image}`, import.meta.url)),
          item.image,
        );
        panels++;
      });
    }
    assert.equal(panels, 25);
    for (const pattern of lesson.sections.find((s) => s.slug === 'models').patterns) {
      assert.ok(
        lesson.sections.some((s) => s.slug === pattern.practice),
        pattern.practice,
      );
    }
  },
);
