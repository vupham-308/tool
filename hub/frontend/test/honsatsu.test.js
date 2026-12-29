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
  unitKey,
} from '../src/japanese/honsatsu.js';
import { answerPicks, choiceCount, choiceScore, completionOnly, gradeLocal, matchesReference, progressPicks, reopenAnswers, savedProgress } from '../src/japanese/answers.js';

test('installed lessons 26–33 retain their textbook structure, assets and gradable answer keys', {
  skip: !Array.from({ length: 8 }, (_, i) => 26 + i).every((n) =>
    existsSync(new URL(`../japanese/data/honsatsu/${n}/lesson.json`, import.meta.url))),
}, () => {
  const counts = { 26: [7, 8], 27: [7, 8], 28: [6, 7], 29: [7, 9], 30: [6, 8], 31: [8, 8], 32: [6, 7], 33: [8, 8] };
  for (const [id, [bCount, mCount]] of Object.entries(counts)) {
    const lesson = JSON.parse(readFileSync(new URL(`../japanese/data/honsatsu/${id}/lesson.json`, import.meta.url), 'utf8'));
    assert.equal(lesson.sections.length, 2 + bCount + 3 + mCount, id);
    assert.equal(new Set(lesson.sections.map((s) => s.no)).size, lesson.sections.length, id);
    assert.equal(honSections(lesson.sections).length, lesson.sections.length, id);
    for (const [prefix, count] of [['b', bCount], ['c', 3], ['m', mCount]]) {
      for (let n = 1; n <= count; n++) assert.ok(lesson.sections.some((s) => s.slug === `${prefix}${n}`), `${id}/${prefix}${n}`);
    }
    for (const asset of honAssets(lesson.sections)) {
      assert.ok(existsSync(new URL(`../japanese/data/honsatsu/${id}/${asset}`, import.meta.url)), `${id}/${asset}`);
    }
    const dialogue = lesson.sections.find((s) => s.kind === 'dialogue');
    assert.equal(dialogue.publishTiming, true, id);
    assert.ok(dialogue.script.every((line) => Number.isFinite(line.start) && line.end > line.start), id);
    for (const section of lesson.sections) {
      if (section.course) assert.equal(section.course, 'mondai');
      if (section.passage) {
        assert.ok(section.passageWords.length > 0, `${id}/${section.slug}`);
        const plainLength = section.passage.replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1').length;
        let last = 0;
        for (const [start, end, lemma] of section.passageWords) {
          assert.ok(start >= last && end > start && end <= plainLength, `${id}/${lemma}`);
          assert.ok(lesson.words[lemma]?.vi, `${id}/${lemma}`);
          last = end;
        }
      }
      if (section.kind !== 'task') continue;
      assert.ok(section.instructionJa && section.instruction, `${id}/${section.slug}`);
      if (section.open) {
        assert.ok(section.items.every((it) => it.answer.every((a) => a === null)));
        continue;
      }
      const picks = Object.fromEntries(section.items.map((it, i) => [i, Object.fromEntries(it.answer.map((a, f) =>
        [f, a.split('／')[0].replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1')]))]));
      const result = gradeLocal(section, picks);
      assert.equal(result.all, choiceCount(section), `${id}/${section.slug}`);
      assert.equal(result.ok, result.all, `${id}/${section.slug}`);
    }
  }
});

const practiceCounts = [
  [39, 8, 32], [40, 7, 28], [41, 8, 34], [42, 7, 28], [43, 8, 32], [44, 8, 32],
  [45, 7, 28], [46, 8, 32], [47, 6, 24], [48, 5, 22], [49, 7, 32], [50, 7, 28],
];
const practiceData = (id, file) => new URL(`../japanese/data/honsatsu/${id}/${file}`, import.meta.url);

test('installed lessons 39–50 include the complete digital B and C practice', {
  skip: !practiceCounts.every(([id]) => existsSync(practiceData(id, 'lesson.json'))),
}, () => {
  for (const [id, bCount, questionCount] of practiceCounts) {
    const { sections, workbook } = JSON.parse(readFileSync(practiceData(id, 'lesson.json'), 'utf8'));
    const practice = sections.filter((unit) => unit.tab === 'practice');
    const b = practice.filter((unit) => unit.kind === 'task');
    const c = practice.filter((unit) => unit.kind === 'roleplay');
    assert.equal(b.length, bCount, String(id));
    assert.equal(c.length, 3, String(id));
    assert.equal(b.flatMap((unit) => unit.items).length, questionCount, String(id));
    const pages = workbook.pages.filter((page) => page.tab === 'practice');
    assert.equal(pages.length, 2, String(id));
    assert.equal(pages.flatMap((page) => page.slots).length, questionCount, String(id));
    for (const unit of b) {
      const label = `${id}/${unit.slug}`;
      assert.ok(unit.referenceSample && unit.example && unit.instructionJa && unit.instruction, label);
      assert.equal(choiceCount(unit), 0, label);
      assert.ok(unit.items.every((item) => (item.prompt || item.image) && !item.promptImage && item.answer[0]), label);
    }
    for (const unit of c) {
      assert.equal(unit.variants.length, 3, `${id}/${unit.slug}`);
      assert.ok(unit.variants.every((variant) => variant.turns.length >= 2));
      assert.ok(unit.variants[0].image);
    }
    for (const file of honAssets(practice)) {
      assert.ok(existsSync(practiceData(id, file)), `${id}/${file}`);
    }
  }
});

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

test('old textbook listening links open the matching lesson and listening exercise', () => {
  const first = honRoute('#mon-32-1', sections);
  assert.equal(first.lesson, '32');
  assert.equal(first.slug, 'm1');
  const second = honRoute('#mon-50-2', sections);
  assert.equal(second.lesson, '50');
  assert.equal(second.slug, 'm2');
  assert.equal(second.unit.course, 'mondai');
});

test('Mondai references retain a separate identity and read the existing progress', () => {
  const saved = { honsatsu: { 1: { picks: { old: true } } }, mondai: { 1: done } };
  assert.equal(unitKey(sections[4]), 'mondai:1');
  assert.equal(stateOf(sections[4], saved), done);
  assert.deepEqual(stateOf(sections[2], saved), { picks: {}, checked: false });
});

test('legacy completion-only records are not answers; clearing a typed answer still syncs', () => {
  assert.equal(completionOnly({ _done: { 0: true } }), true);
  assert.equal(completionOnly({ _done: { 0: true }, 0: { 0: '' } }), false);
  assert.deepEqual(answerPicks({ _done: { 0: true }, 0: { 0: 'draft' } }), { 0: { 0: 'draft' } });
  assert.deepEqual(answerPicks(undefined), {});
});

test('Mondai 1 and 2 are separate top-level exercise entries with stable routes and course ids', () => {
  const nav = honUnitNav(sections, honRoute('#hon-34-m2', sections));
  assert.deepEqual(
    nav.map((s) => s.slug),
    ['m1', 'm2', 'm8'],
  );
  assert.equal(nav[0].label, 'Bài 1');
  assert.equal(nav[1].label, 'Bài 2');
  assert.equal(nav[1].course, 'mondai');
  assert.equal(honRoute('#hon-34-m2', sections).unit.no, 2);
  assert.equal(sections[4].label, undefined); // navigation does not mutate source sections
});

test('media signing includes individual question and example images, with duplicates removed', () => {
  const files = honAssets([
    { image: 'shared.jpg', exampleImage: 'ex.jpg', sourceImages: ['next.jpg'],
      items: [{ image: 'q1.jpg' }, { image: 'q2.jpg', promptImage: 'prompt.jpg' }] },
    { track: 'CD25', image: 'shared.jpg', items: [] },
    { variants: [{ image: 'roleplay.jpg' }, { label: '1' }] },
  ]);
  assert.deepEqual(files, ['shared.jpg', 'ex.jpg', 'next.jpg', 'q1.jpg', 'q2.jpg', 'prompt.jpg', 'CD25.mp3', 'roleplay.jpg']);
});

test('changing an answer invalidates a grade, removes legacy completion flags and preserves other inputs', () => {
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

test('reference ticks accept kana, mixed kanji and kana, spaces, and listed variants', () => {
  assert.equal(matchesReference('いけ', '{行け|いけ}。'), true);
  assert.equal(matchesReference('駅で　まって。', '{駅|えき}で{待っ|まっ}て。'), true);
  assert.equal(matchesReference('ろんどん', 'ロンドン／ローマ'), true);
  assert.equal(matchesReference('あしたはれる でしょうか。 ......ええ、にしのそらがあかいですから、 たぶん はれるでしょう。',
    'あした{晴れる|はれる}でしょうか。ええ、{西|にし}の{空|そら}が{赤い|あかい}ですから、たぶん{晴れる|はれる}でしょう。'), true);
  assert.equal(matchesReference('よるあそく ひとりで あるかない ほうが いいです。',
    '{夜|よる}{遅く|おそく}{一人|ひとり}で{歩か|あるか}ないほうがいいです。'), false);
  assert.equal(matchesReference('ええ、こむ かもしれませんから、かって おきます。',
    'ええ、{込む|こむ}かもしれませんから、{買っ|かっ}ておきます。'), true);
  assert.equal(matchesReference('ええ、バスのなかで きぶんが わるくなる かもしらませんから、のんでおくんです。',
    'ええ、バスの{中|なか}で{気分|きぶん}が{悪く|わるく}なるかもしれませんから、{飲ん|のん}でおくんです。'), false);
  assert.equal(matchesReference('いかない', '{行け|いけ}。'), false);
  assert.equal(matchesReference(' ', '{行け|いけ}。'), false);
  assert.equal(matchesReference('ab', 'a+b'), false);
});

test('manual completion syncs with the answers but stays outside the answer fields', () => {
  const picks = { 0: { 0: 'はい。' } };
  assert.deepEqual(savedProgress(progressPicks(picks, true)), { picks, completed: true });
  assert.deepEqual(savedProgress(progressPicks(picks, false)), { picks, completed: false });
  assert.deepEqual(answerPicks(progressPicks({}, true)), {});
  assert.equal(completionOnly(progressPicks({}, true)), false);
  assert.equal(savedProgress({ _done: { 0: true } }).completed, false);
});

test('reopening an exercise preserves typed and selected answers and clears feedback', () => {
  const picks = { 0: { 0: 'わすれろ', 1: 'わすれるな' }, 1: { 0: '○' } };
  const checked = { picks, checked: true, ok: 1, all: 1, result: [[{ right: null }]] };
  assert.deepEqual(reopenAnswers(checked), { picks, checked: false, ok: null, all: null });
  assert.equal(checked.checked, true);
});

test('typed answers reveal the book answers and only choices count toward the score', () => {
  const sec = {
    fields: [{ type: 'text' }, { options: ['a', 'b'] }],
    items: [
      { answer: ['{音楽|おんがく}を{聞|き}きます。', 'b'] },
      { answer: [null, null] },
    ],
  };
  const result = gradeLocal(sec, { 0: { 0: '別の答え', 1: 'b' }, _done: { 0: true } });
  assert.equal(result.ok, 1);
  assert.equal(result.all, 1);
  assert.deepEqual(result.items[0][0], { right: null, answer: sec.items[0].answer[0] });
  assert.deepEqual(result.items[1], [null, null]);
  const legacyResult = [[{ right: true }, { right: false }], [null, null]];
  assert.deepEqual(choiceScore(sec, { checked: true, result: legacyResult }), { ok: 0, all: 1 });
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
      assert.equal(result.all, choiceCount(s), s.slug);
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
