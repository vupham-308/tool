// Where a wrong question is asked again ("Tự động hỏi lại"):  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { retryIndex } from '../src/study-quiz/flashcards/utils.js';

const q = (n) => ['cur', ...Array.from({ length: n }, (_, i) => 'q' + (i + 1))];

test('100 questions left: at least 50 come before the retry', () => {
  const queue = q(100);
  assert.equal(retryIndex(queue, () => false, true, () => 0), 51);          // earliest: after q50
  assert.equal(retryIndex(queue, () => false, true, () => 0.9999), 101);   // latest: at the end
  for (let i = 0; i < 500; i++) assert.ok(retryIndex(queue) >= 51);
});

test('odd count rounds up, in order goes to the end, nothing left goes to the end', () => {
  assert.equal(retryIndex(q(3), () => false, true, () => 0), 3);    // 2 of 3 first
  assert.equal(retryIndex(q(1), () => false, true, () => 0), 2);    // the only one first
  assert.equal(retryIndex(q(10), () => false, false), 11);
  assert.equal(retryIndex(['cur'], () => false, true, () => 0), 1);
});

test('retries already waiting are not counted in the half', () => {
  // cur, r1 (retry), q1, r2 (retry), q2, q3, q4: 4 not answered -> after q2 (index 5)
  const queue = ['cur', 'r1', 'q1', 'r2', 'q2', 'q3', 'q4'];
  assert.equal(retryIndex(queue, (k) => k.startsWith('r'), true, () => 0), 5);
});

import { fmtDuration, fmtTime } from '../src/study-quiz/flashcards/utils.js';

test('durations in words and timer clock', () => {
  assert.equal(fmtDuration(25_000), '25 giây');
  assert.equal(fmtDuration(245_000), '4 phút 5 giây');
  assert.equal(fmtDuration(3_729_000), '1 giờ 2 phút 9 giây');
  assert.equal(fmtDuration(7_205_000), '2 giờ 5 giây');
  assert.equal(fmtDuration(1675 * 60_000 + 25_000), '1 ngày 3 giờ 55 phút');
  assert.equal(fmtDuration(0), '0 giây');
  assert.equal(fmtTime(245_000), '4:05');
  assert.equal(fmtTime(3_729_000), '1:02:09');
});
