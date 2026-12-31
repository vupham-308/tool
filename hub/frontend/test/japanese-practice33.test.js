import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { guidedSession, resolveGuidedReview, stages } from '../src/japanese/practice33.js';
import { words,groups,subset,labels,exercise,session,record,due,matches,dialogues,findWord,clipPath,optionAudio,rubySlice,updateSavedRun } from '../src/japanese/practice33.js';

test('correct gap fills play the complete sentence and wrong choices stay silent',()=>{
  for(const word of words)word.examples.forEach((ex,e)=>{
    const q={id:word.id,type:'fill',e};
    assert.deepEqual(optionAudio(q,ex.target),{word,ex});
    assert.equal(optionAudio(q,'wrong'),null);
  });
});
test('only Japanese options are read aloud and distractors use their own audio',()=>{
  const q={id:2,type:'context',e:0};
  for(const type of ['meaning','context','listen'])assert.equal(optionAudio({...q,type},'ném'),null);
  assert.equal(optionAudio({...q,type:'translate'},'投げます').word.id,4);
  assert.equal(clipPath(words[0]),'../jp33/natural/jf_alpha-1-0.mp3');
  assert.equal(clipPath(words[0],words[0].examples[0]),'../jp33/jf_alpha-1-1.mp3');
});
test('saved kanji-reading prompts become context prompts without regrading completed answers',()=>{
  const run={items:[{type:'reading',id:2,e:0},{type:'reading',id:4,e:1}],pos:0,graded:{ok:true},xp:5};
  const updated=updateSavedRun(run);
  assert.equal(updated.pos,1);
  assert.equal(updated.graded,null);
  assert.equal(updated.xp,5);
  assert.equal(exercise(updated.items[1]).correct,words[3].examples[1].vi);
  assert.equal(updateSavedRun({...run,graded:null}).pos,0);
  assert.equal(due({legacy:{type:'reading',due:0}},1).length,0);
});
test('furigana covers kanji only and each voice has a clip for every prompt',()=>{
  assert.equal(words[0].ruby,'逃{に}げます');
  assert.equal(words[1].ruby,'騒{さわ}ぎます');
  assert.equal(words[19].ruby,'締{し}め切{き}り');
  for(const word of words){
    assert.equal(word.ruby.replace(/\{[^}]+\}/g,''),word.word);
    for(const ex of [null,...word.examples]){
      const path=clipPath(word,ex);
      assert.ok(existsSync(new URL('../public/'+path.slice(3),import.meta.url)),path);
      if(ex)assert.equal(rubySlice(ex.ruby,0,ex.ja.length),ex.ruby);
    }
  }
});

test('lesson 33 covers all 50 unique entries, has 271 annotated examples and audio',()=>{
  assert.equal(words.length,50);
  assert.equal(new Set(words.map(w=>w.reading)).size,50);
  const path=new URL('../japanese/data/vocabulary/33/lesson.json',import.meta.url);
  if(existsSync(path)){
    const lesson=JSON.parse(readFileSync(path,'utf8'));
    assert.deepEqual(lesson.pages.flatMap(p=>p.entries.map(x=>x.reading)).sort(),words.map(w=>w.reading).sort());
  }
  const unique=new Set();
  for (const w of words) {
    assert.equal(w.examples.length,w.id===4||w.id>=31?6:5);
    for (const e of w.examples) {
      assert.ok(e.vi && e.target && e.ja.includes(e.target),e.ja);
      assert.equal(e.parts.join(''),e.ja);
      assert.ok(e.parts.length>1);
      assert.doesNotMatch(e.kana,/[一-龯々{}]/u);
      assert.ok(matches(e.ja,e)&&matches(e.kana,e));
      unique.add(e.ja);
    }
    for(let i=0;i<=w.examples.length;i++){
      const file=new URL('../public/'+clipPath(w,w.examples[i-1]).slice(3),import.meta.url);
      assert.ok(readFileSync(file).length>3000,file.href);
    }
  }
  assert.equal(unique.size,271);
});
test('guided session introduces all words in five ordered stages and uses linked examples',()=>{
  const {items}=guidedSession();
  assert.equal(stages.length,5);
  for(let stage=0;stage<stages.length;stage++){
    const questions=items.filter(q=>q.stage===stage);
    assert.deepEqual(questions.filter(q=>q.type==='match'),questions.slice(-2));
    assert.ok(questions.length>=60&&questions.length<=80);
    for(const word of words.slice(stage*10,stage*10+10)){
      const index=questions.findIndex(q=>q.type==='intro'&&q.id===word.id);
      assert.deepEqual(questions.slice(index,index+3).map(q=>q.type),['intro','meaning','translate']);
      assert.ok(questions.slice(index+3,index+6).some(q=>q.type==='exampleRead'&&q.id===word.id));
    }
  }
  assert.deepEqual(items.filter(q=>q.type==='intro').map(q=>q.id),words.map(w=>w.id));
  let stage=0;
  for(const q of items){
    assert.ok(q.stage===stage||q.stage===stage+1);
    stage=q.stage;
    assert.ok(q.id<=(stage+1)*10);
    const {e,options}=exercise(q);
    assert.ok(e.ja);
    if(['meaning','translate','context'].includes(q.type))assert.equal(options.length,4);
  }
  assert.equal(stage,4);
});
test('guided review skips completed sentences and keeps grades during format migration',()=>{
  const card=(type,e)=>({type,id:1,e,stage:0,through:1});
  const legacy={mode:'learn',guidedVersion:2,items:[card('example',0),card('listen',1),card('example',1)],
    pos:0,graded:{ok:true}};
  const migrated=updateSavedRun(legacy);
  assert.deepEqual(migrated.items.map(q=>q.type),['example','listenOrder','exampleRead']);
  assert.deepEqual(migrated.graded,legacy.graded);
  const items=[card('exampleRead',0),card('listenOrder',1),card('context',0),card('match',0)];
  const resumed=resolveGuidedReview({items,pos:2,history:{0:{ok:true},1:{ok:true}}},{});
  assert.equal(resumed.items[resumed.pos].type,'context');
  assert.equal(resumed.items[resumed.pos].e,2);
  const repeated=Array.from({length:5},(_,e)=>[card('context',e),card('listenOrder',e)]).flat();
  const capped=resolveGuidedReview({items:[...repeated,card('read',0),card('match',0)],pos:10},{});
  assert.equal(capped.items[capped.pos].type,'match');
});
test('adaptive review favors a missed skill and persists its chosen exercise',()=>{
  let run=guidedSession();
  const pos=run.items.findIndex(q=>q.adaptive);
  const missed=record({}, {id:1,type:'order',e:0},false,false);
  run=resolveGuidedReview({...run,pos},missed);
  assert.equal(run.items[pos].id,1);
  assert.equal(run.items[pos].type,'order');
  assert.ok(run.items[pos].review);
  assert.equal(resolveGuidedReview(run,{}),run);
});
test('resuming a legacy stage keeps the graded answer and moves pending matching to the end',()=>{
  const items=['intro','match','match','read','fill'].map(type=>({type,stage:0}));
  const run=updateSavedRun({items,pos:1,graded:{ok:true}});
  assert.equal(run.pos,1);
  assert.deepEqual(run.items.map(q=>q.type),['intro','match','read','fill','match']);
  assert.deepEqual(run.graded,{ok:true});
});
test('all modes resolve to valid prompts and unambiguous choice keys',()=>{
  assert.equal(groups.length,10);
  for(let g=0;g<groups.length;g++){
    for(const mode of Object.keys(labels)){
      const r=session(mode,g,{},subset(g)[0].id,0);
      assert.ok(r.items.length);
      if(mode==='exam')assert.equal(new Set(r.items.map(q=>q.id)).size,50);
      if(mode==='learn')assert.equal(r.items.filter(q=>q.type==='intro').length,5);
      if(mode==='story')assert.ok(findWord(dialogues[g][0]).examples[dialogues[g][1]-1]);
      for(const q of r.items){
        assert.notEqual(q.type,'reading');
        const {e,correct,options,parts}=exercise(q);
        if(q.type==='listen'){
          assert.equal(correct,e.ja);
          assert.equal(options,undefined);
          continue;
        }
        assert.ok(correct&&options.includes(correct));
        assert.equal(new Set(options).size,4);
        assert.equal(parts.length,e.parts.length);
        assert.notDeepEqual(parts.map(i=>e.parts[i]),e.parts);
      }
    }
  }
});
test('kana matching tolerates punctuation, katakana and mixed input but checks small tsu',()=>{
  const e=findWord(5).examples[1];
  assert.ok(matches('キソク を 守ってください！',e));
  assert.equal(matches('きそくをまもてください',e),false);
});
test('reviews keep listening and speaking separate and change examples',()=>{
  const q={id:1,type:'read',e:4};
  const stats=record(record({},q,false,false,10),{...q,type:'listen'},true,false,10);
  assert.equal(due(stats,11).length,1);
  const review=session('review',0,stats);
  assert.equal(review.items.find(x=>x.type==='read').e,0);
  assert.equal(due(stats,86400010).length,2);
  assert.equal(due(record(stats,q,true,false,12),13).length,0);
});
