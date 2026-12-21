import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePageSelection } from '../src/pdf-tools/pageSelection.js';

test('select individual pages, inclusive ranges, and combinations in document order', () => {
  assert.deepEqual(parsePageSelection('7,8', 10), [7, 8]);
  assert.deepEqual(parsePageSelection('7-10', 10), [7, 8, 9, 10]);
  assert.deepEqual(parsePageSelection(' 7 - 10, 1, 8, 3–4 ', 10), [1, 3, 4, 7, 8, 9, 10]);
  assert.deepEqual(parsePageSelection('1-1', 1), [1]);
});

test('reject malformed selections rather than silently selecting part of the input', () => {
  for (const text of ['', ' ', '7,', ',7', '7,,8', '7.5', '7 8', '7-8-9', 'abc', '-1', '1e1']) {
    assert.throws(() => parsePageSelection(text, 10), Error, text);
  }
});

test('reject reversed ranges, unavailable pages, and unsafe numeric values', () => {
  for (const text of ['10-7', '0', '11', '1,11', '0-3', '7-11', '99999999999999999999']) {
    assert.throws(() => parsePageSelection(text, 10), Error, text);
  }
  assert.throws(() => parsePageSelection('1', 0), Error);
});
