// Reading Japanese flashcard keys aloud (Web Speech):  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rankVoices, speechText } from '../src/study-quiz/flashcards/speech.js';

test('speechText reads the kana part and drops grammar marks', () => {
  assert.equal(speechText('おくれます (II) [じかんに～] / 遅れます [時間に～]'), 'おくれます');
  assert.equal(speechText('かた / 方'), 'かた');
  assert.equal(speechText('[お]さら / [お]皿'), 'おさら');
  assert.equal(speechText('まいとし (まいねん) / 毎年'), 'まいとし');
  assert.equal(speechText('～きょうしつ / ～教室'), 'きょうしつ');
  assert.equal(speechText('こんな ～'), 'こんな');
  assert.equal(speechText('－ほん (－ぽん、－ぼん) / －本'), 'ほん');
  assert.equal(speechText('きが つきます (I) [わすれものに～] / 気が つきます [忘れ物に～]'), 'きが つきます');
  assert.equal(speechText('フリーマーケット'), 'フリーマーケット');
  assert.equal(speechText('[ちょっと] おねがいが あるんですが。 / [ちょっと] お願いが あるんですが。'), 'ちょっと おねがいが あるんですが。');
  assert.equal(speechText('iPSさいぼう / iPS細胞'), 'iPSさいぼう');
});

test('speechText falls back to the kanji part, and skips keys with nothing Japanese', () => {
  assert.equal(speechText('世界'), '世界');
  assert.equal(speechText('DVD - DVD'), '');
  assert.equal(speechText('Invoice'), '');
  assert.equal(speechText(''), '');
});

test('rankVoices puts Nanami Online first and keeps only Japanese voices', () => {
  const v = (name, lang, localService = true) => ({ name, lang, localService });
  const ranked = rankVoices([
    v('Microsoft Haruka - Japanese (Japan)', 'ja-JP'),
    v('Google 日本語', 'ja-JP', false),
    v('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
    v('Microsoft Keita Online (Natural) - Japanese (Japan)', 'ja-JP', false),
    v('Microsoft Nanami Online (Natural) - Japanese (Japan)', 'ja-JP', false),
  ]).map((x) => x.name);
  assert.deepEqual(ranked, [
    'Microsoft Nanami Online (Natural) - Japanese (Japan)',
    'Microsoft Keita Online (Natural) - Japanese (Japan)',
    'Google 日本語',
    'Microsoft Haruka - Japanese (Japan)',
  ]);
});
