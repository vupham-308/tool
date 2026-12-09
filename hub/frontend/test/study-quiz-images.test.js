// Question pictures: JSON "image", matching files, zip read / write:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseQuestionsJson, pendingImages, setToJson } from '../src/study-quiz/flashcards/jsonImport.js';
import { findImageFile, imagePath, imageSrc, isMediaRole, normPath, resolveCardImages, resolveImage, setImageUrlFetcher, storedImage } from '../src/study-quiz/flashcards/images.js';
import { cardProblem } from '../src/study-quiz/flashcards/utils.js';
import { readSetZip, setToZip } from '../src/study-quiz/flashcards/zipExport.js';
import { crc32, readZip, writeZip } from '../src/study-quiz/flashcards/zip.js';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const PNG_DATA_URL = 'data:image/png;base64,' + Buffer.from(PNG).toString('base64');

test('stored image values and their addresses', () => {
  assert.equal(storedImage(' https://ex.com/a.png '), 'https://ex.com/a.png');
  assert.equal(storedImage('IMG:' + ID.toUpperCase()), 'img:' + ID);
  assert.equal(storedImage(''), '');
  for (const bad of ['http://ex.com/a.png', 'javascript:alert(1)', 'cau1.png', 'https://ex.com/a b.png']) assert.equal(storedImage(bad), null);
  assert.equal(imageSrc('img:' + ID), '');   // uploaded: its address is asked from the API (resolveImage)
  assert.equal(imagePath('img:' + ID), 'api/images/' + ID);
  assert.equal(imageSrc('https://ex.com/a.png'), 'https://ex.com/a.png');
  assert.equal(imageSrc('javascript:alert(1)'), '');
});

test('JSON "image": links, uploaded refs, data URLs and file names; bad values skip the question', () => {
  const r = parseQuestionsJson(JSON.stringify({ questions: [
    { question: 'Q1', image: 'https://ex.com/1.png', choices: ['a', 'b'], answer: 'a' },
    { question: '', img: 'images/Cau2.PNG', choices: ['a', 'b'], answer: 'b' },
    { question: 'Q3', picture: PNG_DATA_URL, answer: 'x' },
    { question: 'Q4', image: 'img:' + ID, answer: 'y' },
    { question: 'Q5', image: 'http://ex.com/5.png', answer: 'z' },
    { question: 'Q6', image: 'not a picture', answer: 'z' },
    { question: '', answer: 'no question, no picture' },
  ] }));
  assert.deepEqual(r.cards.map((c) => c.img), ['https://ex.com/1.png', 'images/Cau2.PNG', PNG_DATA_URL, 'img:' + ID]);
  assert.equal(r.skipped.length, 3);
  assert.match(r.skipped[0], /Câu 5: .*https/);
  assert.deepEqual(pendingImages(r.cards), ['images/Cau2.PNG', PNG_DATA_URL]);
  // A picture-only question is valid
  assert.equal(cardProblem(r.cards[1], 1), null);
});

test('same text with different pictures is not a duplicate', () => {
  const r = parseQuestionsJson(JSON.stringify([
    { question: 'Con gì?', image: 'https://ex.com/cat.png', answer: 'Mèo' },
    { question: 'Con gì?', image: 'https://ex.com/dog.png', answer: 'Mèo' },
    { question: 'Con gì?', image: 'https://ex.com/dog.png', answer: 'Mèo' },
  ]));
  assert.equal(r.cards.length, 2);
});

test('file names match by path, then by unique file name', () => {
  const files = new Map([['images/cau1.png', 'A'], ['a/x.png', 'B'], ['b/x.png', 'C']]);
  assert.equal(normPath('.\\Images\\Cau1.png'), 'images/cau1.png');
  assert.equal(findImageFile('./Images/cau1.PNG', files).blob, 'A');
  assert.equal(findImageFile('cau1.png', files).blob, 'A');
  assert.equal(findImageFile('a/x.png', files).blob, 'B');
  assert.match(findImageFile('x.png', files).error, /nhiều ảnh/);
  assert.match(findImageFile('nope.png', files).error, /không thấy/);
});

test('resolveCardImages uploads each file once and reports what is missing', async () => {
  const cards = parseQuestionsJson(JSON.stringify([
    { question: 'Q1', image: 'cau1.png', answer: 'a' },
    { question: 'Q2', image: 'images/cau1.png', answer: 'b' },
    { question: 'Q3', image: PNG_DATA_URL, answer: 'c' },
    { question: 'Q4', image: 'missing.png', answer: 'd' },
    { question: '', image: 'gone.png', answer: 'e' },
    { question: 'Q6', image: 'https://ex.com/6.png', answer: 'f' },
  ])).cards;
  const sent = [];
  const upload = async (blob) => { sent.push(blob); return 'img:' + String(sent.length).padStart(12, '0').padStart(36, '0'); };
  const problems = await resolveCardImages(cards, new Map([['images/cau1.png', new Blob([PNG])]]), upload);
  assert.equal(sent.length, 2);   // cau1.png once (two questions) + the data URL
  assert.equal(cards[0].img, cards[1].img);
  assert.match(cards[0].img, /^img:/);
  assert.match(cards[2].img, /^img:/);
  assert.equal(cards[3].img, '');
  assert.equal(cards[5].img, 'https://ex.com/6.png');
  assert.equal(problems.length, 2);
  // The picture-only question lost its picture: no longer valid
  assert.ok(cardProblem(cards[4], 4));
});

test('zip: write then read back (stored), crc32', async () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const blob = writeZip([{ name: 'questions.json', data: '{"a":"ả"}' }, { name: 'images/x.png', data: PNG }]);
  const entries = await readZip(blob);
  assert.deepEqual(entries.map((e) => e.name), ['questions.json', 'images/x.png']);
  assert.equal(new TextDecoder().decode(entries[0].data), '{"a":"ả"}');
  assert.deepEqual([...entries[1].data], [...PNG]);
});

test('zip: deflated entries (as written by Windows / 7-Zip) are inflated', async () => {
  // Build a one-entry zip with method 8 by hand
  const data = new TextEncoder().encode('[{"question":"Q","answer":"A"}]'.repeat(20));
  const deflated = new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  const stored = new Uint8Array(await writeZip([{ name: 'q.json', data: deflated }]).arrayBuffer());
  const dv = new DataView(stored.buffer);
  const cd = stored.length - 22 - (46 + 6);
  dv.setUint16(8, 8, true); dv.setUint32(14, crc32(data), true); dv.setUint32(22, data.length, true);
  dv.setUint16(cd + 10, 8, true); dv.setUint32(cd + 16, crc32(data), true); dv.setUint32(cd + 24, data.length, true);
  const [e] = await readZip(stored);
  assert.equal(new TextDecoder().decode(e.data), new TextDecoder().decode(data));
});

test('set -> zip -> import: pictures are put in the zip and matched back by path', async () => {
  const set = { name: 'Ảnh', cards: [
    { type: 'FLASHCARD', k: '', a: 'Mèo', img: 'img:' + ID },
    { type: 'FLASHCARD', k: 'Q2', a: 'Chó', img: 'https://ex.com/dog.png' },
    { type: 'FLASHCARD', k: 'Q3', a: 'Gà', img: 'img:' + ID.replace('0f8', '1f8') },
  ] };
  const resolve = async (ref) => (ref === 'img:' + ID ? 'https://r2.test/' + ID : 'https://r2.test/missing');
  const load = async (url) => (url.endsWith(ID) ? new Response(PNG) : new Response('nope', { status: 404 }));
  const r = await setToZip(set, load, resolve);
  assert.equal(r.images, 1);
  assert.equal(r.missed, 1);
  const z = await readSetZip(r.blob);
  assert.deepEqual([...z.files.keys()], ['images/' + ID + '.png']);
  const back = parseQuestionsJson(z.json);
  assert.deepEqual(back.cards.map((c) => c.img), ['images/' + ID + '.png', 'https://ex.com/dog.png', 'img:' + ID.replace('0f8', '1f8')]);
  assert.equal(findImageFile(back.cards[0].img, z.files).blob.type, 'image/png');
});

test('setToJson writes "image" and keeps picture-only questions', () => {
  const json = JSON.parse(setToJson({ name: 'S', cards: [{ type: 'FLASHCARD', k: '', a: 'x', img: 'img:' + ID }] }, (c) => 'P:' + c.img));
  assert.deepEqual(json.questions, [{ question: '', image: 'P:img:' + ID, answer: 'x' }]);
});

test('uploaded picture addresses are asked once and cached; roles that may add pictures', async () => {
  let calls = 0;
  setImageUrlFetcher(async (path) => { calls++; return { url: 'https://r2.test/' + path, expiresIn: 1800 }; });
  assert.equal(await resolveImage('img:' + ID), 'https://r2.test/api/images/' + ID + '/url');
  assert.equal(await resolveImage('IMG:' + ID.toUpperCase()), 'https://r2.test/api/images/' + ID + '/url');
  assert.equal(calls, 1);
  assert.equal(await resolveImage('https://ex.com/a.png'), 'https://ex.com/a.png');
  setImageUrlFetcher(async () => { throw new Error('404'); });
  assert.equal(await resolveImage('img:' + ID), '');
  setImageUrlFetcher(null);
  assert.ok(isMediaRole('VERIFIED_USER') && isMediaRole('ADMIN'));
  assert.ok(!isMediaRole('USER') && !isMediaRole(undefined));
});
