import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { vocabularyLesson, vocabularyTarget } from '../src/japanese/vocabulary.js';

test('vocabulary opens the active textbook/listening/reading lesson and accepts only lessons 26–50', () => {
  for (const hash of ['#hon-35-b2', '#mon-35-1', '#doc-35-1', '#35-1']) assert.equal(vocabularyTarget(hash), '#vocab-35');
  for (const hash of ['#hon-25-models', '#doc', '', '#hon-51-models']) assert.equal(vocabularyTarget(hash), '#vocab-26');
  assert.equal(vocabularyLesson('#vocab-50'), '50');
  for (const hash of ['#vocab-51', '#vocab-25', '#vocab-26-extra', '']) assert.equal(vocabularyLesson(hash), '26');
});

const indexPath = new URL('../japanese/data/vocabulary/index.json', import.meta.url);
test('installed vocabulary transcribes both source pages for lessons 26–50', { skip: !existsSync(indexPath) }, () => {
  const index = JSON.parse(readFileSync(indexPath, 'utf8'));
  assert.deepEqual(index.map((lesson) => lesson.id), Array.from({ length: 25 }, (_, i) => String(i + 26)));
  let count = 0;
  for (const item of index) {
    const base = `../japanese/data/vocabulary/${item.id}/`;
    const lesson = JSON.parse(readFileSync(new URL(`${base}lesson.json`, import.meta.url), 'utf8'));
    assert.equal(lesson.schema, 2);
    assert.equal(lesson.pages.length, 2);
    assert.deepEqual(lesson.sections, []);
    assert.deepEqual(lesson.pages.map((p) => p.sourcePage), [2 + 6 * (Number(item.id) - 26), 3 + 6 * (Number(item.id) - 26)]);
    for (const page of lesson.pages) {
      assert.deepEqual(Object.keys(page).sort(), ['entries', 'sourcePage']);
      assert.ok(page.entries.length);
      for (const entry of page.entries) {
        assert.ok(entry.reading && !/[{}\[\]ⅠⅡⅢ~～〜*※]/.test(entry.reading));
        assert.ok(entry.kana.trim());
        assert.equal(typeof entry.kanji, 'string');
        assert.ok(entry.meaning.trim());
        assert.ok(['Từ vựng chính', 'Hội thoại', 'Đọc thêm'].includes(entry.section));
        count++;
      }
    }
  }
  assert.equal(count, 1137);
});
