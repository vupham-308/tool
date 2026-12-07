// JSON import of Study quiz questions:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractJson, looksLikeJson, parseQuestionsJson } from '../src/study-quiz/flashcards/jsonImport.js';

const correctTexts = (c) => c.options.filter((o) => c.correct.includes(o.id)).map((o) => o.text);

test('multiple-choice questions: answer by text, letter, index, "B. text" and arrays', () => {
  const r = parseQuestionsJson(JSON.stringify([
    { question: 'Q1', choices: ['DOM Script', 'JSX', 'TypeScript', 'HTML Parser'], answer: 'JSX', explain: 'why' },
    { question: 'Q2', choices: ['A. Controllers', 'B. Templates', 'C. Components', 'D. Modules'], answer: 'C' },
    { question: 'Q3', options: ['x', 'y', 'z'], correct: 2 },
    { question: 'Q4', choices: ['useState', 'useReducer', 'useEffect'], answer: ['A', 'B. useReducer'] },
    { question: 'Q5', choices: { A: 'one', B: 'two' }, answer: 'B' },
    { question: 'Q6', choices: [{ text: 'p' }, { text: 'q', correct: true }] },
  ]));
  assert.equal(r.error, '');
  assert.deepEqual(r.skipped, []);
  assert.equal(r.cards.length, 6);
  assert.ok(r.cards.every((c) => c.type === 'CHOICE'));
  assert.deepEqual(correctTexts(r.cards[0]), ['JSX']);
  assert.equal(r.cards[0].explain, 'why');
  assert.equal(r.cards[0].theory, '');
  const t = parseQuestionsJson('[{ "question": "Q", "choices": ["a", "b"], "answer": "a", "theory": " T " }, { "question": "R", "choices": ["a", "b"], "answer": "b", "reference": "Ref" }]');
  assert.deepEqual(t.cards.map((c) => c.theory), ['T', 'Ref']);
  assert.deepEqual(r.cards[1].options.map((o) => o.text), ['Controllers', 'Templates', 'Components', 'Modules']);
  assert.deepEqual(correctTexts(r.cards[1]), ['Components']);
  assert.deepEqual(correctTexts(r.cards[2]), ['z']);
  assert.deepEqual(correctTexts(r.cards[3]), ['useState', 'useReducer']);
  assert.equal(r.cards[3].multi, true);
  assert.equal(r.cards[0].multi, false);
  assert.deepEqual(correctTexts(r.cards[4]), ['two']);
  assert.deepEqual(correctTexts(r.cards[5]), ['q']);
});

test('wrapper object with a name, Key - Answer cards mixed in', () => {
  const r = parseQuestionsJson('{ "name": "SBA301", "questions": [ { "term": "Deadline", "definition": "Hạn chót" }, { "question": "Q", "choices": ["a", "b"], "answer": "a" } ] }');
  assert.equal(r.name, 'SBA301');
  assert.deepEqual(r.cards.map((c) => c.type), ['FLASHCARD', 'CHOICE']);
  assert.equal(r.cards[0].a, 'Hạn chót');
});

test('bad questions are skipped with a reason, bad JSON gives an error', () => {
  const r = parseQuestionsJson(JSON.stringify([
    { question: 'ok', choices: ['a', 'b'], answer: 'a' },
    { question: 'no match', choices: ['a', 'b'], answer: 'c' },
    { question: 'no correct', choices: ['a', 'b'] },
    { question: 'one option', choices: ['a'], answer: 'a' },
    { question: 'ok', choices: ['a', 'b'], answer: 'a' },
    'text',
  ]));
  assert.equal(r.cards.length, 1);
  assert.equal(r.skipped.length, 5);
  assert.match(r.skipped[0], /^Câu 2: .*"c"/);
  assert.match(parseQuestionsJson('[{ "question": ').error, /JSON chưa đúng cú pháp/);
  assert.match(parseQuestionsJson('{ "x": 1 }').error, /Không thấy danh sách/);
  assert.equal(looksLikeJson('  [ {'), true);
  assert.equal(looksLikeJson('Deadline - Hạn chót'), false);
  assert.equal(looksLikeJson('```json\n[]\n```'), true);
});

test('AI answers: JSON inside a ```json block or after a sentence is extracted', () => {
  const q = '[{ "question": "Q", "choices": ["a", "b"], "answer": "a" }]';
  assert.equal(parseQuestionsJson('```json\n' + q + '\n```').cards.length, 1);
  assert.equal(parseQuestionsJson('Đây là 1 câu hỏi:\n\n```\n' + q + '\n```\nChúc bạn học tốt!').cards.length, 1);
  assert.equal(parseQuestionsJson('Đây là kết quả:\n' + q + '\nHết.').cards.length, 1);
  assert.equal(extractJson('  ' + q + '  '), q);
});

test('setToJson: a quiz set round-trips through parseQuestionsJson', async () => {
  const { setToJson } = await import('../src/study-quiz/flashcards/jsonImport.js');
  const src = parseQuestionsJson(JSON.stringify({ name: 'Bộ A', questions: [
    { question: 'Q1', choices: ['a', 'b', 'c'], answer: 'b', explain: 'vì', theory: 'lt' },
    { question: 'Q2', choices: ['x', 'y', 'z'], answer: ['A', 'C'] },
  ] }));
  const json = setToJson({ name: 'Bộ A', cards: src.cards });
  const back = parseQuestionsJson(json);
  assert.equal(back.error, '');
  assert.equal(back.name, 'Bộ A');
  assert.deepEqual(back.cards.map(correctTexts), [['b'], ['x', 'z']]);
  assert.equal(back.cards[0].explain, 'vì');
  assert.equal(back.cards[0].theory, 'lt');
  assert.equal(back.cards[1].multi, true);
});
