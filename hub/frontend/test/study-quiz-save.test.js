// Saving a set sends only what changed (PATCH /api/sets/{id}):  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { baseOf, cardKey, patchBody } from '../src/study-quiz/flashcards/store.js';

const U = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const card = (id, k, a) => ({ id, key: id, type: 'FLASHCARD', k, a });
const body = (base, cards) => patchBody(base, 'Bộ', cards, cards.map(cardKey));

test('nothing changed: only name and version', () => {
  const cards = [card(U(1), 'A', '1'), card(U(2), 'B', '2')];
  assert.deepEqual(body(baseOf('Bộ', cards), cards), { name: 'Bộ', changed: [], deleted: [] });
});

test('edited, new and removed cards; order kept', () => {
  const base = baseOf('Bộ', [card(U(1), 'A', '1'), card(U(2), 'B', '2'), card(U(3), 'C', '3')]);
  const cards = [card(U(1), 'A', '1'), card('tmp1', 'X', 'x'), card(U(3), 'C', 'ba')];
  const b = body(base, cards);
  assert.deepEqual(b.deleted, [U(2)]);
  assert.equal(b.order, undefined);
  assert.deepEqual(b.changed.map((x) => [x.ref, x.position, x.question.id, x.question.answer]),
    [['tmp1', 1, null, 'x'], [undefined, 2, U(3), 'ba']]);
});

test('moved cards: whole order with refs for new ones', () => {
  const base = baseOf('Bộ', [card(U(1), 'A', '1'), card(U(2), 'B', '2')]);
  const b = body(base, [card(U(2), 'B', '2'), card('tmp1', 'X', 'x'), card(U(1), 'A', '1')]);
  assert.deepEqual(b.order, [U(2), 'tmp1', U(1)]);
});

test('duplicate or unknown ids: send the whole set instead', () => {
  const base = baseOf('Bộ', [card(U(1), 'A', '1')]);
  assert.equal(body(base, [card(U(1), 'A', '1'), card(U(1), 'A', '1')]), null);
  assert.equal(body(base, [card(U(5), 'A', '1')]), null);
});
