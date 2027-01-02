import test from 'node:test';
import assert from 'node:assert/strict';
import { fieldScore, reviewDetails, reviewLabel, workbookScore } from '../src/japanese/gradeFeedback.js';

test('only an exact match suppresses the explanation', () => {
  assert.equal(reviewDetails({ status: 'EXACT', explanation: 'Exact match' }), null);
  for (const status of ['ACCEPTED', 'INCORRECT', 'GRAMMAR_MISMATCH', 'MEANING_CHANGED', 'UNKNOWN']) {
    const review = { status, message: 'Contextual feedback' };
    assert.equal(reviewDetails(review), review);
  }
});

test('workbook excludes uncertain feedback even from an old saved score', () => {
  const unknown = { right: false, review: { status: 'UNKNOWN', message: '' } };
  assert.equal(reviewLabel(unknown.review), 'Chưa đủ căn cứ để chấm');
  assert.equal(fieldScore(unknown), null);
  assert.deepEqual(workbookScore({ items: [[
    { right: true }, { right: true }, { right: false }, unknown, { right: null },
  ]] }, { ok: 2, all: 4 }), { ok: 2, all: 3, pending: 1 });
});

test('a reference-only field stays separate from a blank required field', () => {
  assert.deepEqual(workbookScore({ items: [[
    { right: false, review: { status: 'UNANSWERED' } }, { right: null },
    { review: { status: 'CONTEXT_DEPENDENT' } },
    { advisory: true, review: { status: 'GRAMMAR_MISMATCH' } },
  ]] }, {}), { ok: 0, all: 1, pending: 1 });
});
