// Reading flashcards aloud (Web Speech):  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { detectLang, rankVoices, sideLang, speechText } from '../src/study-quiz/flashcards/speech.js';

test('speechText (ja) reads the kana part and drops grammar marks', () => {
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
  assert.equal(speechText('世界'), '世界');
  assert.equal(speechText('Invoice'), '');
  assert.equal(speechText(''), '');
});

test('speechText (vi / en) keeps the words, drops marks and Japanese notes', () => {
  assert.equal(speechText('chậm, muộn [giờ]', 'vi'), 'chậm, muộn giờ');
  assert.equal(speechText('～ như thế này', 'vi'), 'như thế này');
  assert.equal(speechText('vị, ngài (kính ngữ của ひと)', 'vi'), 'vị, ngài');
  assert.equal(speechText('－ cái (trợ số từ dùng để đếm vật nhỏ)', 'vi'), 'cái (trợ số từ dùng để đếm vật nhỏ)');
  assert.equal(speechText('to be late [for a time]', 'en'), 'to be late for a time');
  assert.equal(speechText('～', 'vi'), '');
});

test('detectLang and sideLang', () => {
  assert.equal(detectLang('かた / 方'), 'ja');
  assert.equal(detectLang('vị, ngài (kính ngữ của ひと)'), 'vi');
  assert.equal(detectLang('invoice'), 'en');
  assert.equal(detectLang('ga'), 'en');
  assert.equal(detectLang('～'), '');
  // A Vietnamese side: short words without marks ("ga", "lon") are still read in Vietnamese
  assert.equal(sideLang(['ga', 'lon', 'chai', 'rác cháy được', 'bên cạnh', 'nơi để']), 'vi');
  assert.equal(sideLang(['invoice', 'receipt', 'apple']), 'en');
  assert.equal(sideLang(['かた / 方', 'ごみ', 'ガス']), 'ja');
  assert.equal(sideLang(['～', '']), '');
});

test('rankVoices: best voice per language first, other languages left out', () => {
  const v = (name, lang, localService = true) => ({ name, lang, localService });
  const all = [
    v('Microsoft Haruka - Japanese (Japan)', 'ja-JP'),
    v('Google 日本語', 'ja-JP', false),
    v('Microsoft Aria Online (Natural) - English (United States)', 'en-US', false),
    v('Microsoft David - English (United States)', 'en-US'),
    v('Microsoft Keita Online (Natural) - Japanese (Japan)', 'ja-JP', false),
    v('Microsoft Nanami Online (Natural) - Japanese (Japan)', 'ja-JP', false),
    v('Microsoft An - Vietnamese (Vietnam)', 'vi-VN'),
    v('Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)', 'vi-VN', false),
  ];
  assert.deepEqual(rankVoices(all, 'ja').map((x) => x.name), [
    'Microsoft Nanami Online (Natural) - Japanese (Japan)',
    'Microsoft Keita Online (Natural) - Japanese (Japan)',
    'Google 日本語',
    'Microsoft Haruka - Japanese (Japan)',
  ]);
  assert.equal(rankVoices(all, 'vi')[0].name, 'Microsoft HoaiMy Online (Natural) - Vietnamese (Vietnam)');
  assert.equal(rankVoices(all, 'vi').length, 2);
  assert.equal(rankVoices(all, 'en')[0].name, 'Microsoft Aria Online (Natural) - English (United States)');
});
