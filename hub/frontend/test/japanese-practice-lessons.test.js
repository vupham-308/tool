import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {preparePracticeCourse} from '../src/japanese/practiceCourse.js';
import {exercise,guidedSession,matches,pairWords} from '../src/japanese/practice33.js';
import {assessSpeech} from '../src/japanese/speech33.js';

test('lessons 34–40 retain source ordering and end each stage with all its matching pairs',()=>{
  for(let lesson=34;lesson<=40;lesson++){
    const data=JSON.parse(readFileSync(new URL('../src/japanese/practice-lessons/'+lesson+'.json',import.meta.url)));
    const course=preparePracticeCourse(lesson,data);
    const run=guidedSession(course);
    assert.deepEqual(run.items.filter(q=>q.type==='intro').map(q=>q.id),data.map(w=>w.id));
    assert.equal(course.stages.length,5);
    const [min,max]=[Math.min(...course.batches.map(x=>x.length)),Math.max(...course.batches.map(x=>x.length))];
    assert.ok(max-min<=1);
    for(let stage=0;stage<5;stage++){
      const items=run.items.filter(q=>q.stage===stage);
      const matching=items.filter(q=>q.type==='match');
      assert.deepEqual(items.slice(-matching.length),matching);
      assert.deepEqual(matching.flatMap(q=>pairWords(q,course).map(w=>w.id)),course.batches[stage].map(w=>w.id));
    }
    for(const q of run.items){
      const {correct,options}=exercise(q,course);
      if(['translate','meaning','context'].includes(q.type)){
        assert.equal(new Set(options).size,4);
        assert.ok(options.includes(correct));
      }
    }
    for(const word of course.words){
      assert.equal(new Set(word.examples.map(e=>e.ja)).size,5,word.word);
      for(const e of word.examples){
        assert.equal(e.parts.join(''),e.ja);
        assert.ok(e.parts.length>=2&&e.ja.includes(e.target),e.ja);
        assert.doesNotMatch(e.kana,/[一-龯々]/u,e.ja);
        assert.equal(matches(e.kana,e),true,e.ja);
        assert.equal(assessSpeech(e.ja,e,95,course.words).ok,true,e.ja);
      }
    }
  }
});
