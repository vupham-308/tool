import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import data from '../src/japanese/practice-lessons/48.json' with {type:'json'};
import {preparePracticeCourse} from '../src/japanese/practiceCourse.js';
import {clipPath,exercise,guidedSession,matches} from '../src/japanese/practice33.js';

const course=preparePracticeCourse(48,data);
test('Lesson 48 preserves the 22 textbook slots and contains five distinct validated examples per slot',()=>{
  assert.deepEqual(course.words.map(w=>w.id),Array.from({length:22},(_,i)=>i+1));
  for(const w of course.words){
    assert.equal(w.lesson,48);
    assert.equal(new Set(w.examples.map(e=>e.ja)).size,5);
    for(const e of w.examples){
      assert.equal(e.parts.join(''),e.ja);
      assert.equal(e.ja.split(e.target).length,2,e.ja);
      assert.ok(e.vi && matches(e.ja,e));
      assert.match(clipPath(w,e),/\/jp48\/(natural\/)?jf_alpha-/);
    }
  }
});

const textbook=new URL('../japanese/data/vocabulary/48/lesson.json',import.meta.url);
test('Lesson 48 uses the local textbook order', {skip:!existsSync(textbook)},()=>{
  const entries=JSON.parse(readFileSync(textbook,'utf8').replace(/^\uFEFF/,'')).pages.flatMap(p=>p.entries);
  assert.deepEqual(data.map(w=>[w.sourceReading,w.sourceKanji]),entries.map(e=>[e.reading,e.kanji]));
});

test('Lesson 48 runs five stages and matches each word exactly once at the end of its stage',()=>{
  const {items}=guidedSession(course);
  assert.equal(course.stages.length,5);
  for(const [i,batch] of course.batches.entries()){
    const stage=items.filter(q=>q.stage===i);
    const pairs=stage.filter(q=>q.type==='match');
    assert.deepEqual(stage.slice(-pairs.length),pairs);
    assert.deepEqual(pairs.flatMap(q=>q.pairIds),batch.map(w=>w.id));
    for(const q of stage.filter(q=>['meaning','translate','context'].includes(q.type))){
      const {correct,options}=exercise(q,course);
      assert.equal(new Set(options).size,4);
      assert.ok(options.includes(correct));
    }
  }
});
