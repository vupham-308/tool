import test from 'node:test';
import assert from 'node:assert/strict';
import { answerEm, inlineParts } from '../src/japanese/inlineAnswers.js';

const textFields = [{ type: 'text' }, { type: 'text' }];
test('inline blanks preserve the sentence, punctuation and field order', () => {
  assert.deepEqual(inlineParts('（　）あとで、（　）。', textFields), ['', 'あとで、', '。']);
  assert.deepEqual(inlineParts('先に( )、あとで( )。', textFields), ['先に', '、あとで', '。']);
  assert.equal(inlineParts('（説明）あとで、（　）。', textFields), null);
  assert.equal(inlineParts('（　）あとで、（　）。', [{ options: ['a', 'b'] }, { type: 'text' }]), null);
});

test('initial size follows the canonical visible answer, not furigana or accepted alternatives', () => {
  assert.equal(answerEm('{図書館|としょかん}へ'), 4.5);
  assert.equal(answerEm('{図書館|としょかん}へ／ながいべつのこたえ'), 4.5);
  assert.equal(answerEm(undefined), 6);
  assert.ok(answerEm('よみます') < answerEm('ゆっくりよんでからかえします'));
});
