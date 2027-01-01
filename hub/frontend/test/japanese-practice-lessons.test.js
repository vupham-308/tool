import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import test from 'node:test';
import lesson26 from '../src/japanese/practice-lessons/26.json' with {type:'json'};
import lesson27 from '../src/japanese/practice-lessons/27.json' with {type:'json'};
import lesson28 from '../src/japanese/practice-lessons/28.json' with {type:'json'};
import lesson29 from '../src/japanese/practice-lessons/29.json' with {type:'json'};
import lesson30 from '../src/japanese/practice-lessons/30.json' with {type:'json'};
import lesson31 from '../src/japanese/practice-lessons/31.json' with {type:'json'};
import lesson32 from '../src/japanese/practice-lessons/32.json' with {type:'json'};
import lesson41 from '../src/japanese/practice-lessons/41.json' with {type:'json'};
import lesson42 from '../src/japanese/practice-lessons/42.json' with {type:'json'};
import lesson45 from '../src/japanese/practice-lessons/45.json' with {type:'json'};
import lesson48 from '../src/japanese/practice-lessons/48.json' with {type:'json'};
import {preparePracticeCourse} from '../src/japanese/practiceCourse.js';
import {clipPath,exercise,guidedSession,matches} from '../src/japanese/practice33.js';
import {assessSpeech} from '../src/japanese/speech33.js';

for(const [lesson,count,data] of [[26,47,lesson26],[27,44,lesson27],[28,54,lesson28],[29,52,lesson29],[30,48,lesson30],[31,40,lesson31],[32,57,lesson32],[41,60,lesson41],[42,54,lesson42],[45,28,lesson45],[48,22,lesson48]]){
  const course=preparePracticeCourse(lesson,data);
  test(`Lesson ${lesson} preserves the textbook slots and contains five distinct validated examples per slot`,()=>{
    assert.deepEqual(course.words.map(w=>w.id),Array.from({length:count},(_,i)=>i+1));
    for(const w of course.words){
      assert.equal(w.lesson,lesson);
      assert.equal(new Set(w.examples.map(e=>e.ja)).size,5);
      for(const e of w.examples){
        assert.ok(e.parts.length>=2,e.ja);
        assert.equal(e.parts.join(''),e.ja);
        assert.equal(e.ja.split(e.target).length,2,e.ja);
        assert.ok(e.vi && matches(e.ja,e));
        assert.ok(clipPath(w,e).startsWith(`../jp${lesson}/`));
      }
    }
  });

  const textbook=new URL(`../japanese/data/vocabulary/${lesson}/lesson.json`,import.meta.url);
  test(`Lesson ${lesson} uses the local textbook order`, {skip:!existsSync(textbook)},()=>{
    const entries=JSON.parse(readFileSync(textbook,'utf8').replace(/^\uFEFF/,'')).pages.flatMap(p=>p.entries);
    assert.deepEqual(data.map(w=>[w.sourceReading,w.sourceKanji]),entries.map(e=>[e.reading,e.kanji]));
  });

  test(`Lesson ${lesson} runs five stages and matches each word exactly once at the end of its stage`,()=>{
    const {items}=guidedSession(course);
    assert.equal(course.stages.length,5);
    for(const [i,batch] of course.batches.entries()){
      const stage=items.filter(q=>q.stage===i);
      const pairs=stage.filter(q=>q.type==='match');
      assert.deepEqual(stage.slice(-pairs.length),pairs);
      assert.deepEqual(pairs.flatMap(q=>q.pairIds),batch.map(w=>w.id));
      for(const q of stage.filter(q=>['meaning','translate','context'].includes(q.type))){
        const {correct,options}=exercise(q,course);
        assert.equal(new Set(options.map(value=>value.trim().toLocaleLowerCase('vi'))).size,4);
        assert.ok(options.includes(correct));
      }
    }
  });
}

test('Japanese emergency numbers accept their usual printed form in authored kana sentences',()=>{
  const {words}=preparePracticeCourse(45,lesson45);
  assert.ok(matches('事件を目撃したら110番に電話します。',words[9].examples[0]));
  assert.ok(matches('火事を見つけたら１１９番に電話してください。',words[10].examples[0]));
  assert.equal(matches('火事を見つけたら110番に電話してください。',words[10].examples[0]),false);
  assert.ok(assessSpeech('じけんをもくげきしたら100とおばんにでんわします。',words[9].examples[0]).ok);
  assert.ok(assessSpeech('かじをみつけたら119ばんにでんわしてください。',words[10].examples[0]).ok);
  assert.equal(assessSpeech('かじをみつけたら110ばんにでんわしてください。',words[10].examples[0]).ok,false);
});

test('lessons retain contextual readings for titles and weekdays',()=>{
  assert.ok(lesson26[40].examples.every(([ruby])=>ruby.includes('様{さま}')));
  assert.ok(lesson27[19].examples.every(([ruby])=>ruby.includes('方{かた}')));
  const {words}=preparePracticeCourse(28,lesson28);
  const saturday=words[49].examples[0];
  assert.ok(saturday.ruby.includes('土{ど}'));
  assert.ok(matches(saturday.kana.replace(/[（）「」]/g,''),saturday));
});
