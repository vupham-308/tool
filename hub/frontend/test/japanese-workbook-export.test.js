import test from 'node:test';
import assert from 'node:assert/strict';
import { workbookSnapshot, workbookAssets } from '../src/japanese/workbookExport.js';
import { bookPageGeometry } from '../src/japanese/workbookRender.js';
import { existsSync, readFileSync } from 'node:fs';

const lesson = { id: '26', title: '第26課', sections: [
  { no: 3, tab: 'models', items: [] },
  { no: 21, label: '練習B 1', title: 'B1', tab: 'practice', kind: 'task', fields: [{ type: 'text' }, { type: 'text' }],
    items: [{ part: '1)', prompt: 'Question 1', image: 'one.jpg', answer: ['PRIVATE KEY', 'PRIVATE KEY'] },
      { part: '2)', prompt: 'Question 2', answer: ['PRIVATE KEY', 'PRIVATE KEY'] }] },
  { no: 31, label: '練習C 1', tab: 'practice', kind: 'roleplay', variants: [{ label: 'Mẫu', turns: [{ sp: 'A', t: 'Hello' }] },
    { label: '1', turns: [{ sp: 'A', t: 'Another' }] }] },
  { no: 1, label: '問題 1', tab: 'exercises', kind: 'listening', course: 'mondai' },
  { no: 2, label: '問題 2', tab: 'exercises', kind: 'listening', course: 'mondai' },
], workbook: { pages: [
  { image: 'book-b1.jpg', page: 5, tab: 'practice', slots: [{ section: 21, item: 0, y: .2, x: .2, width: .7 }] },
  { image: 'book-b2.jpg', page: 6, tab: 'practice', slots: [] },
  { image: 'book-m1.jpg', page: 8, tab: 'exercises', slots: [
    { section: 1, item: 0, course: 'mondai', y: .1, x: .2, width: .7, mode: 'overlay' },
    { section: 2, item: 0, course: 'mondai', y: .2, x: .2, width: .7, mode: 'overlay' },
  ] },
] } };
const mondai = { sections: [
  { no: 1, question: 'Listen', fields: [{ type: 'text' }], script: [{ part: '1)', t: 'Spoken question' }],
    items: [{ part: '1)', answer: [null], sample: 'PRIVATE SAMPLE' }] },
  { no: 2, question: 'Choose', fields: [{ options: ['○', '×'] }], script: [{ part: '1)', sp: '★', t: 'Statement' }],
    items: [{ part: '1)', answer: ['×'] }] },
] };

test('export uses typed answers and choices across both stores, keeps partial blanks, and never leaks grading data', () => {
  const saved = { honsatsu: { 21: { picks: { 0: { 0: 'My answer', 1: '  ' }, 1: { 0: '', 1: '' }, _done: { 0: true } }, result: 'PRIVATE RESULT' },
    31: { picks: { 1: { 0: 'My dialogue' } } } }, mondai: { 1: { picks: { 0: { 0: 'My listening answer' } } },
    2: { picks: { 0: { 0: '○' } } } } };
  const before = JSON.stringify(saved);
  const result = workbookSnapshot(lesson, saved, 'all', mondai);
  assert.equal(result.itemCount, 3);
  assert.equal(result.answerCount, 3);
  assert.equal(result.sections[0].items[0].fields[1].value, '  ');
  assert.equal(result.sections[1].items[0].prompt, 'Spoken question');
  assert.equal(result.sections[2].items[0].prompt, 'Statement');
  assert.equal(result.sections[2].items[0].fields[0].value, '○');
  assert.ok(!JSON.stringify(result).includes('PRIVATE'));
  assert.equal(JSON.stringify(saved), before);
  assert.deepEqual(workbookAssets(result), ['honsatsu/26/book-b1.jpg', 'honsatsu/26/book-b2.jpg', 'honsatsu/26/book-m1.jpg']);
  const practice = workbookSnapshot(lesson, saved, 'practice', mondai);
  assert.equal(practice.itemCount, 1);
  assert.equal(practice.pages.length, 2);
  assert.equal(practice.pages[0].entries[0].text, 'My answer ／   ');
  assert.equal(practice.pages[1].entries.length, 0);
  assert.equal(workbookSnapshot(lesson, saved, 'exercises', mondai).itemCount, 2);
});

test('page geometry preserves source width and adds exactly one line per insertion, with no height change for overlays', () => {
  const entries = [
    { y: .5, x: .2, width: .7, text: '1' },
    { y: .1, x: .2, width: .7, text: 'overlay', mode: 'overlay' },
    { y: .5, x: .2, width: .7, text: '2' },
  ];
  const result = bookPageGeometry(1000, 1500, entries);
  assert.equal(result.width, 1050);
  assert.equal(result.height, 1500 + 50 + 2 * 31);
  assert.deepEqual(result.entries.map((e) => e.text), ['overlay', '1', '2']);
  assert.throws(() => bookPageGeometry(1000, 1500, [{ y: 2, x: .2, width: .7 }]));
});

test('printed choice marks preserve the page height and handwritten alternatives have space', () => {
  const slot = { x: .2, y: .4, width: .6, choiceAreas: [[.2, .35, .06, .02]] };
  const empty = bookPageGeometry(600, 900, [{ ...slot, text: '' }]);
  const marked = bookPageGeometry(600, 900, [{ ...slot, text: 'a', choice: slot.choiceAreas[0] }]);
  const written = bookPageGeometry(600, 900, [{ ...slot, text: '別の答え' }]);
  assert.equal(marked.height, empty.height);
  assert.ok(marked.entries[0].cut > .37 * 900);
  assert.equal(written.height, empty.height + written.lineHeight);
});

test('overflow shares one answer row after the whole question, while short fields stay inline', () => {
  const sample = structuredClone(lesson);
  const slots = sample.workbook.pages[0].slots;
  Object.assign(slots[0], { mode: 'overlay', field: 0, width: .1 });
  slots.push({ ...slots[0], field: 1, y: .23 });
  const measure = (value) => Array.from(value).length * 20;
  const snapshot = (first, second) => workbookSnapshot(sample,
    { honsatsu: { 21: { picks: { 0: { 0: first, 1: second } } } } }, 'practice').pages[0].entries;
  const long = 'お金を払わなくてもいい';
  const fit = bookPageGeometry(1000, 1500, snapshot('よみます', long), measure);
  assert.equal(fit.entries[0].text, 'よみます');
  assert.equal(fit.entries[0].mode, 'overlay');
  assert.deepEqual(fit.entries[1].lines, [`Ô 2 ${long}`]);
  assert.equal(fit.height, 1550 + fit.lineHeight);

  const compact = bookPageGeometry(1000, 1500, snapshot('よみました', ''), (value, size) => value.length * (size - .5));
  assert.equal(compact.entries[0].mode, 'overlay');
  assert.ok(compact.entries[0].fontSize < compact.fontSize);
  assert.equal(compact.height, 1550);

  const both = bookPageGeometry(1000, 1500, snapshot(long, long), measure);
  assert.equal(both.entries.length, 1);
  assert.equal(both.entries[0].cut, 345);
  assert.deepEqual(both.entries[0].lines, [`Ô 1 ${long} ／ Ô 2 ${long}`]);

  const partial = bookPageGeometry(1000, 1500, snapshot(long, ''), measure);
  assert.equal(partial.entries[0].cut, 345);
  assert.deepEqual(partial.entries[0].lines, [`Ô 1 ${long}`]);

  const veryLong = 'あ'.repeat(80);
  const wrapped = bookPageGeometry(1000, 1500, snapshot(veryLong, ''), measure);
  assert.ok(wrapped.entries[0].lines.length > 1);
  assert.equal(wrapped.entries[0].lines.join(''), `Ô 1 ${veryLong}`);
  assert.equal(wrapped.height, 1550 + wrapped.entries[0].lines.length * wrapped.lineHeight);
});

const localLesson = new URL('../japanese/data/honsatsu/26/lesson.json', import.meta.url);
test('installed lesson 26 maps every B and Mondai answer to four original book pages; B alone stays on two pages', { skip: !existsSync(localLesson) }, () => {
  const data = JSON.parse(readFileSync(localLesson, 'utf8'));
  const mon = JSON.parse(readFileSync(new URL('../japanese/data/mondai/26/lesson.json', import.meta.url), 'utf8'));
  const saved = { honsatsu: {}, mondai: {} };
  for (const unit of data.sections.filter((s) => ['practice', 'exercises'].includes(s.tab))) {
    const source = unit.course ? mon.sections.find((s) => s.no === unit.no) : unit;
    saved[unit.course || 'honsatsu'][unit.no] = { picks: Object.fromEntries((source.items || []).map((it, i) =>
      [i, Object.fromEntries((it.fields || source.fields).map((_, f) => [f, 'TEST']))])) };
  }
  const all = workbookSnapshot(data, saved, 'all', mon);
  assert.equal(all.pages.length, 4);
  assert.equal(all.pages.reduce((n, p) => n + p.entries.length, 0), all.itemCount);
  assert.equal(all.itemCount, 55);
  const practice = workbookSnapshot(data, saved, 'practice', mon);
  assert.deepEqual(practice.pages.map((p) => p.page), [5, 6]);
  assert.deepEqual(practice.pages.map((p) => p.entries.length), [16, 12]);
});

test('viewed, checked, whitespace, stale indexes and retired completion markers do not count as written work', () => {
  const saved = { honsatsu: { 21: { checked: true, picks: { 0: { 0: ' \n', 1: '' }, 99: { 0: 'stale' }, _done: { 0: true } } },
    31: { picks: { _done: { 0: true } } } }, mondai: {} };
  assert.equal(workbookSnapshot(lesson, saved, 'all', mondai).itemCount, 0);
  const preview = workbookSnapshot(lesson, saved, 'practice', mondai);
  assert.equal(preview.pages.length, 2);
  assert.equal(preview.answerCount, 0);
  assert.ok(preview.pages.flatMap((page) => page.entries).every((entry) => entry.text === ''));
  assert.deepEqual(workbookSnapshot(lesson, saved, 'exercises', mondai).pages.map((page) => page.page), [8]);
  assert.throws(() => workbookSnapshot(lesson, saved, 'models', mondai));
});

for (const n of Array.from({ length: 25 }, (_, i) => i + 26)) {
  const honPath = new URL(`../japanese/data/honsatsu/${n}/lesson.json`, import.meta.url);
  const monPath = new URL(`../japanese/data/mondai/${n}/lesson.json`, import.meta.url);
  test(`lesson ${n}: every saved field appears once, original B pages stay together, and empty previews cover both scopes`,
    { skip: !existsSync(honPath) || !existsSync(monPath) }, () => {
      const data = JSON.parse(readFileSync(honPath, 'utf8'));
      const mon = JSON.parse(readFileSync(monPath, 'utf8'));
      const saved = { honsatsu: {}, mondai: {} }, expected = [];
      for (const unit of data.sections.filter((s) => ['practice', 'exercises'].includes(s.tab) && s.kind !== 'roleplay')) {
        const source = unit.course ? mon.sections.find((s) => s.no === unit.no) : unit;
        const store = unit.course || 'honsatsu';
        saved[store][unit.no] = { picks: Object.fromEntries(source.items.map((it, i) => [i,
          Object.fromEntries((it.fields || source.fields).map((_, f) => {
            const text = `USER_${store}_${unit.no}_${i}_${f}_END`;
            expected.push(text); return [f, text];
          }))])) };
      }
      const snapshot = workbookSnapshot(data, saved, 'all', mon);
      assert.equal(snapshot.pages.length, 4);
      const text = snapshot.pages.flatMap((page) => page.entries).map((entry) => entry.text).join('\n');
      for (const value of expected) assert.equal(text.split(value).length - 1, 1, value);
      assert.equal(snapshot.answerCount, expected.length);
      for (const scope of ['practice', 'exercises']) {
        const blank = workbookSnapshot(data, {}, scope);
        assert.equal(blank.pages.length, 2);
        assert.equal(blank.itemCount, 0);
        assert.ok(blank.pages.every((page) => page.tab === scope && page.entries.every((entry) => entry.text === '')));
        for (const page of snapshot.pages.filter((p) => p.tab === scope)) {
          assert.doesNotThrow(() => bookPageGeometry(1200, 1800, page.entries));
          assert.ok(existsSync(new URL(`../japanese/data/honsatsu/${n}/${page.image}`, import.meta.url)));
        }
      }
      assert.equal(workbookSnapshot(data, saved, 'practice', mon).pages.length, 2);
    });
}
