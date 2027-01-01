import {test} from 'node:test';
import assert from 'node:assert/strict';
import {words,normalize,matches} from '../src/japanese/practice33.js';
import {assessHeadword, assessSpeech, speechPhrases} from '../src/japanese/speech33.js';
import {analyzeSpeechSamples,boostQuietSpeech} from '../src/japanese/speechAudio.js';

test('quiet speech gain leaves steady noise and already loud signals alone',()=>{
  const samples=Float32Array.from({length:16000},(_,i)=>Math.sin(i*.3)*(i>=4000&&i<11200?.005:.0003));
  const quiet=boostQuietSpeech(samples);
  assert.notEqual(quiet,samples);
  assert.equal(analyzeSpeechSamples(quiet).audible,true);
  const noise=Float32Array.from(samples,(_,i)=>Math.sin(i*.3)*.002);
  assert.equal(boostQuietSpeech(noise),noise);
  const loud=Float32Array.from(samples,value=>value*160);
  assert.equal(boostQuietSpeech(loud),loud);
});

const example=words[4].examples[3];
test('word cards assess only the headword and allow alternate readings',()=>{
  const word=words.find(w=>w.word==='騒ぎます');
  assert.equal(assessHeadword('さわぎます。',word).score,100);
  assert.equal(assessHeadword('騒ぎます',word).score,100);
  assert.equal(assessHeadword('にげます',word).ok,false);
  assert.equal(assessHeadword('さわがないでください',word).ok,false);
  const counter={word:'～本',reading:'ほん、ぽん、ぼん'};
  assert.equal(assessHeadword('ぽん',counter).score,100);
});
test('speech aligns every sentence and keeps the focus word',()=>{
  for(const w of words)for(const e of w.examples){
    const r=assessSpeech(e.ja,e,95);
    assert.equal(r.score,100,e.ja);
    assert.ok(r.ok,e.ja);
    assert.ok(r.pairs.some(p=>p.focus),e.ja);
    assert.equal(r.pairs.map(p=>p.text).join(''),normalize(e.kana));
    assert.equal(assessSpeech('',e).ok,false);
  }
});
test('near match uses weighted mora and does not relax typing',()=>{
  const text='じかんをあもりましょう。';
  const r=assessSpeech(text,example);
  assert.equal(r.score,90);
  assert.equal(r.ok,true);
  assert.equal(assessSpeech(text,example,95).ok,false);
  assert.equal(matches(text,example),false);
  assert.deepEqual(r.pairs.filter(p=>p.diff).map(p=>[p.text,p.heard,p.part]),[['ま','あ','守りましょう。']]);
  assert.equal(assessSpeech('じかんお守りましょう',example).score,100);
  assert.equal(assessSpeech('じかんを',example,70).ok,false);
  assert.equal(assessSpeech('じかんをにげましょう',example,70).ok,false);
});
test('sound length, particles and insertions',()=>{
  const make=(parts,target)=>({parts,target,ja:parts.join(''),kana:parts.join(''),ruby:parts.join('')});
  for(const [target,heard] of [['きて','きって'],['おばさん','おばあさん'],['もっと','もと']]){
    const r=assessSpeech('これは'+heard,make(['これは',target],target),70);
    assert.ok(r.caution);
    assert.ok(!r.ok);
  }
  assert.equal(assessSpeech('わたしわがっこうえいく',make(['わたしは','がっこうへ','いく'],'いく')).score,100);
  assert.equal(assessSpeech('じかんをまもりましょ',example,70).ok,false);
});
test('beginner mode accepts a pause, filler and restart but requires all phrases',()=>{
  const sentence=words[1].examples[1];
  assert.deepEqual(speechPhrases(sentence).map(p=>p.ja),['図書館で','騒がないで','ください。']);
  const r=assessSpeech('としょ、としょかんで……えーと、さわ、さわがないでください',sentence);
  assert.equal(r.score,100);
  assert.equal(r.repaired,true);
  assert.equal(r.threshold,70);
  assert.equal(assessSpeech('としょかんが、としょかんでさわがないでください',sentence).score,100);
  assert.equal(assessSpeech('としょかんでください',sentence).ok,false);
  assert.equal(assessSpeech('としょかんでたべないでください',sentence).ok,false);
  const near='どそかんでさわがないでください';
  assert.ok(assessSpeech(near,sentence,70).score>assessSpeech(near,sentence,95).score);
});
test('a weak signal stays ungraded and a long pause splits the offline audio',()=>{
  const samples=new Float32Array(32_000);
  assert.equal(analyzeSpeechSamples(samples).audible,false);
  for(const [start,end] of [[1600,6400],[19_200,24_000]]){
    for(let i=start;i<end;i++)samples[i]=.02*Math.sin(i*.24);
  }
  const audio=analyzeSpeechSamples(samples);
  assert.equal(audio.audible,true);
  assert.equal(audio.pauses,1);
  assert.equal(audio.clips.length,2);
});
