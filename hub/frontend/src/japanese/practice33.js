import { toHiragana } from 'wanakana';
import data from './practice33.json' with { type: 'json' };
import linkedExamples from './practice33-context.json' with { type: 'json' };

// Match kana already written in the word so okurigana stay outside the ruby.
function headwordRuby({word,reading}) {
  const chunks=word.split(/([一-龯々]+)/u);
  if(chunks.length===1)return word;
  const pattern=chunks.map((c,i)=>i%2?'(.+?)':c.replaceAll('～','')).join('');
  const groups=reading.match(new RegExp('^'+pattern+'$'));
  return chunks.map((c,i)=>i%2&&groups?c+'{'+groups[(i+1)/2]+'}':c).join('');
}
export function rubySlice(ruby, start, count) {
  let pos=0, result='';
  for (const [token,kanji] of ruby.matchAll(/([一-龯々]+)\{[^}]+\}|./gu)) {
    if(pos>=start && pos<start+count)result+=token;
    pos+=(kanji||token).length;
  }
  return result;
}
export const naturalEnding = text => /(?:ます|です)か?[。？]?$/u.test(text);
export function clipPath(w,ex) {
  const variant=naturalEnding(ex?.ja||w.reading)?'natural/':'';
  return '../jp'+(w.lesson??33)+'/'+variant+'jf_alpha-'+w.id+'-'+(ex?.clip||0)+'.mp3';
}
export const prepareWords = (list,extras={}) => list.map(word => ({
  ...word,
  ruby:headwordRuby(word),
  examples: [...word.examples,...(extras[word.id]?[extras[word.id]]:[])].map(([ruby, vi, target, parts], index) => ({
    ruby, vi, target, parts, clip: index + 1,
    ja: ruby.replace(/\{.+?\}/g, ''),
    kana: ruby.replace(/[一-龯々]+\{(.+?)\}/g, '$1'),
  })),
}));
export const words=prepareWords(data,linkedExamples);
export const stages = [
  {title:'Hành động và công việc', detail:'Làm quen với động từ thường gặp'},
  {title:'Nơi chốn và đồ vật', detail:'Dùng lại động từ trong tình huống mới'},
  {title:'Biển báo và lối đi', detail:'Đọc chỉ dẫn, hỏi đường và hỏi giá'},
  {title:'Thông báo và thời gian', detail:'Luyện cách nói đang, còn và khoảng'},
  {title:'Sự cố và giao tiếp', detail:'Kết hợp từ đã học trong câu thực tế'},
];
// Indices ordered by when the sentence is most useful. Prefer familiar words from
// Lessons 26–32, then recycle Lesson 33 vocabulary after it has been introduced.
const routeExamples = [
  [0,1],[0,1],[0,1],[2,5],[0,3],[0,1],[2,0],[1,3],[0,1],[2,3],
  [0,3],[0,2],[2,1],[0,2],[0,1],[0,4],[0,2],[0,2],[0,1],[2,0],
  [0,1],[0,1],[0,2],[0,2],[4,3],[1,2],[4,1],[2,4],[1,3],[0,3],
  [5,2],[5,4],[5,0],[5,0],[5,0],[5,2],[5,4],[5,1],[5,3],[5,0],
  [5,0],[0,5],[5,4],[5,2],[5,0],[5,0],[5,0],[5,0],[0,2],[5,1],
];
const previousLessonChoices = [
  {word:'探します',ruby:'探{さが}します',meaning:'Tìm kiếm'},
  {word:'戻します',ruby:'戻{もど}します',meaning:'Đặt lại chỗ cũ'},
  {word:'続けます',ruby:'続{つづ}けます',meaning:'Tiếp tục'},
  {word:'起きます',ruby:'起{お}きます',meaning:'Thức dậy'},
];
const guidedVersion=3;
export const isStudyCard = type => ['intro','example'].includes(type);
export const alternateGuidedExample = (id,e,course=lesson33) => course.routes[id-1].find(index=>index!==e);

export function guidedSession(course=lesson33) {
  const items = course.stages.flatMap((_,stage) => {
    const batch=course.batches[stage];
    const routeExamples=course.routes;
    const card=(w,type,extra={})=>({id:w.id,type,e:routeExamples[w.id-1][0],stage,through:w.id,...extra});
    const review=(w,through)=>card(w,'context',{adaptive:true,through});
    const warmup=stage===0?[]:course.batches[stage-1].slice(-3).map(w=>review(w,batch[0].id-1));
    const practice=batch.flatMap((w,index)=>{
      const alternative=routeExamples[w.id-1][1];
    const previous=index>0?[review(batch[index-1],w.id-1)]:[];
      return [
        card(w,'intro'),card(w,'meaning'),card(w,'translate'),
        ...previous,card(w,'exampleRead'),
        ...(index%3===1?[card(w,'exampleRead',{e:alternative})]:[]),
        ...(index%2===1&&index%3!==1?[card(w,'order',{e:alternative})]:[]),
      ];
    });
    const mixed=batch.filter((_,index)=>index%2===0)
      .map(w=>card(w,'listenOrder',{through:batch.at(-1).id,e:routeExamples[w.id-1][1]}));
    const size=Math.ceil(batch.length/Math.ceil(batch.length/5));
    const pairs=course===lesson33?[card(batch[0],'match'),card(batch[5],'match')]:
      batch.filter((_,i)=>i%size===0).map((word,i)=>card(word,'match',{pairIds:batch.slice(i*size,(i+1)*size).map(w=>w.id)}));
    return [...warmup,...practice,...mixed,...pairs];
  });
  return {mode:'learn',items,pos:0,ok:0,misses:[],guidedVersion};
}

const reviewTypes=['context','listenOrder','read','order'];
const sentenceTypes=new Set([...reviewTypes,'example','exampleRead','listen','fill','repeat','respond','role','dictate']);
const sentenceOf=(q,course)=>course.words[q.id-1]?.examples[q.e]?.ja;
export function resolveGuidedReview(run,stats,course=lesson33) {
  if(run.graded)return run;
  const before=run.items.slice(0,run.pos);
  const answered=new Set(before.flatMap((q,index)=>
    sentenceTypes.has(q.type)&&run.history?.[index]?.ok?[sentenceOf(q,course)]:[]));
  const visits=new Map();
  for(const q of before){
    if(!sentenceTypes.has(q.type))continue;
    const sentence=sentenceOf(q,course);
    visits.set(sentence,(visits.get(sentence)??0)+1);
  }
  const seenCount=q=>visits.get(sentenceOf(q,course))??0;
  function chooseExample(q) {
    const bank=course.words[q.id-1]?.examples??[];
    const indices=new Set([q.e,...(course.routes[q.id-1]??[]),...bank.keys()]);
    const candidates=[...indices].filter(e=>bank[e]&&!answered.has(bank[e].ja));
    return candidates.find(e=>seenCount({...q,e})===0)??candidates.find(e=>seenCount({...q,e})===1);
  }
  const remaining=run.items.slice(run.pos);
  while(remaining.length){
    const q=remaining[0];
    if(!q.through||!sentenceTypes.has(q.type)||q.adaptive)break;
    const alternative=chooseExample(q);
    if(alternative!==undefined){
      if(alternative!==q.e)remaining[0]={...q,e:alternative};
      break;
    }
    remaining.shift();
  }
  if(remaining.length!==run.items.length-run.pos||remaining[0]!==run.items[run.pos]){
    run={...run,items:[...before,...remaining]};
  }
  const slot=run.items[run.pos];
  if(!slot?.adaptive)return run;
  const seen=run.items.slice(0,run.pos);
  const lastSeen=new Map(seen.map((item,index)=>[item.id,index]));
  const types=seen.slice(-5).map(item=>item.type);
  const reviewCounts=new Map();
  for(const q of seen){
    if(q.stage===slot.stage&&(q.review||q.retry))reviewCounts.set(q.id,(reviewCounts.get(q.id)??0)+1);
  }
  const candidates=[];
  for(const [id,last] of lastSeen){
    if(id>slot.through)continue;
    const gap=run.pos-last;
    const recent=seen[last];
    for(const type of reviewTypes){
      const state=stats[keyOf({id,type})];
      const interval=state?.wrong?3:[3,5,9,12][Math.min(state?.step??0,3)];
      if(gap<interval||type===recent.type)continue;
      const urgency=(state?.wrong?12:0)+(state?.due<=Date.now()?4:0)-2*(state?.step??0);
      const preferred=alternateGuidedExample(id,recent.e,course)??recent.e;
      const e=chooseExample({id,e:preferred});
      if(e===undefined)continue;
      const priority=urgency+Math.min(gap-interval,14)-(types.includes(type)?4:0)-
        seenCount({id,e})*12-(reviewCounts.get(id)??0)*7;
      candidates.push({id,type,e,priority});
    }
  }
  const best=candidates.sort((a,b)=>b.priority-a.priority)[0];
  const fallback=chooseExample(slot);
  if(!best&&fallback===undefined){
    return resolveGuidedReview({...run,items:run.items.filter((_,index)=>index!==run.pos)},stats,course);
  }
  const {adaptive,...review}=slot;
  const next=best?{...review,id:best.id,type:best.type,e:best.e}:{...review,e:fallback};
  return {...run,items:run.items.map((item,index)=>index===run.pos?{...next,review:true}:item)};
}
export const groups = [
  'Hành động thường ngày', 'Giao tiếp ở công ty', 'Trở lại và tái chế', 'Đồ vật và nơi chốn',
  'Quy tắc và biển báo', 'Lối đi và dịch vụ', 'Thông báo thường gặp', 'Số lượng và giới hạn',
  'Sự việc và ứng xử', 'Cảm xúc và giao tiếp',
];
export const subset = g => words.slice(g * 5, g * 5 + 5);
export const findWord = id => words.find(w => w.id === id);
export const lesson33={words,stages,routes:routeExamples,batches:stages.map((_,i)=>words.slice(i*10,(i+1)*10))};
export const pairWords=(q,course=lesson33)=>q.pairIds?q.pairIds.map(id=>course.words[id-1]):subset(Math.floor((q.id-1)/5));
// Resolve the option the learner actually tapped, including distractors.
export function optionAudio(q,value,course=lesson33) {
  const {words}=course;
  if (['meaning','context','listen'].includes(q.type)) return null;
  if (q.type==='fill') {
    const word=words[q.id-1];
    const ex=word.examples[q.e];
    return value===ex.target ? {word,ex} : null;
  }
  if (q.type==='story') {
    const word=words.find(w=>w.examples[q.e].ja===value);
    return {word,ex:word.examples[q.e]};
  }
  const word=words.find(w=>w.word===value);
  return {word};
}
export const speakTypes = ['read', 'repeat', 'respond', 'role', 'listen', 'exampleRead'];
export const listenTypes = ['hear', 'listen', 'dictate', 'repeat', 'story', 'listenOrder'];
export const labels = {
  learn: 'Học từ mới', listen: 'Luyện nghe', speak: 'Luyện nói', write: 'Luyện viết', match: 'Ghép cặp',
  review: 'Ôn tập', exam: 'Kiểm tra', focus: 'Luyện riêng', story: 'Hội thoại', sentence: 'Đọc theo câu',
};
export const prompts = {
  intro: 'Làm quen với từ mới', example: 'Xem cách dùng trong câu', meaning: 'Chọn nghĩa đúng', translate: 'Chọn từ tiếng Nhật',
  exampleRead: 'Đọc câu ví dụ', listenOrder: 'Nghe và ghép câu',
  context: 'Câu này có nghĩa gì?', listen: 'Nghe và nhắc lại câu tiếng Nhật', hear: 'Bạn nghe thấy từ nào?',
  fill: 'Chọn phần còn thiếu', order: 'Ghép câu tiếng Nhật', dictate: 'Gõ lại câu bạn nghe được',
  read: 'Đọc theo câu mẫu', repeat: 'Nghe rồi nhắc lại', respond: 'Nói câu này bằng tiếng Nhật',
  match: 'Ghép từ với nghĩa', story: 'Nghe và chọn lời đáp', role: 'Đến lượt bạn trả lời',
};
export function shuffle(list) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
export const normalize = text => toHiragana(text.normalize('NFKC')
  .replace(/(?<!\d)(110|119)番/gu, (_, number) => number==='110'?'ひゃくとおばん':'ひゃくじゅうきゅうばん')
  .replace(/[\s。、「」(),.!！?？]/g, ''), { passRomaji: true });
export function matches(text, e) {
  // Accept kana, kanji and mixed input. Preserve small っ and long vowels.
  const readings = new Map([...e.ruby.matchAll(/([一-龯々]+)\{(.+?)\}/g)].map(([, a, b]) => [a, b]));
  let value = normalize(text);
  if (value === normalize(e.ja)) return true;
  for (const [a, b] of [...readings].sort(([a], [b]) => b.length - a.length)) value = value.replaceAll(a, b);
  const forms = str => str.replaceAll('わたくし', 'わたし').replaceAll('あした', 'あす')
    .replaceAll('じっぷん', 'じゅっぷん').replaceAll('にっぽんご', 'にほんご');
  return forms(value) === forms(normalize(e.kana));
}

// Each pair points to a spoken cue and a model reply, both from the lesson.
export const dialogues = [
  [2,5,2,3,'Hàng xóm gõ cửa khi bạn đang mở tiệc.','Bạn muốn xin lỗi vì tiếng ồn.'],
  [11,2,11,1,'Đồng nghiệp đang chờ bạn ở văn phòng.','Bạn sắp về đến nơi.'],
  [9,3,9,1,'Bạn đang học cách qua đường.','Bạn nên chú ý điều gì?'],
  [18,1,24,1,'Một du khách chỉ vào biển cấm vào.','Giải thích ý nghĩa của biển báo.'],
  [24,4,24,5,'Bạn đứng trước một công trường.','Vì sao chỗ này cấm vào?'],
  [27,2,27,1,'Bạn đang tìm đường ra khỏi ga.','Lối ra gần nhất ở đâu?'],
  [35,1,23,3,'Bạn chỉ vào biển trên một chiếc máy.','Biển này viết gì?'],
  [38,3,39,4,'Bạn hỏi đường đến nhà ga.','Đi đến ga mất bao lâu?'],
  [43,2,42,2,'Bạn nghe tin từ một người bạn.','Đã xảy ra chuyện gì?'],
  [46,4,46,5,'Bạn trò chuyện với một người bạn.','Vì sao bạn buồn?'],
];
export function skill(type) {
  if (type === 'listen') return 'listen';
  if (speakTypes.includes(type)) return 'speak';
  if (listenTypes.includes(type)) return 'listen';
  if (type === 'order' || type === 'fill') return 'write';
  return 'meaning';
}
export const keyOf = q => q.id + ':' + skill(q.type);
export function due(stats, now = Date.now()) {
  return Object.values(stats).filter(x => x.type !== 'reading' && x.due <= now).sort((a,b) => a.due - b.due);
}
export function updateSavedRun(run,course=lesson33) {
  let items = run.items.map(q => q.type==='reading' ? {...q,type:'context'} : q);
  const history = {...run.history};
  for (const index of Object.keys(history)) {
    if (run.items[index]?.type==='reading') delete history[index];
  }
  const hasLegacyGrade = run.items[run.pos]?.type==='reading' && run.graded;
  const pos = run.pos + Number(Boolean(hasLegacyGrade));
  if(run.mode==='learn' && items[pos]?.stage!==undefined && run.guidedVersion!==guidedVersion){
    const start=pos+Number(Boolean(run.graded));
    if(run.guidedVersion===2){
      items=items.map((q,index)=>index<start?q:q.type==='example'?{...q,type:'exampleRead'}:
        q.type==='listen'?{...q,type:'listenOrder'}:q);
      run={...run,guidedVersion};
    }else{
      const stage=items[pos].stage;
      const kept=items.slice(0,start);
      const completed=new Set(kept.filter(q=>q.stage===stage).map(q=>q.type+':'+q.id));
      const remaining=guidedSession(course).items.filter(q=>q.stage>stage||
        (q.stage===stage&&!completed.has(q.type+':'+q.id)));
      items=[...kept,...remaining];
      run={...run,guidedVersion};
    }
  }
  if(items[pos]?.stage!==undefined){
    // Keep completed questions and any graded answer at their original positions.
    const start=pos+Number(Boolean(run.graded));
    for(let first=start;first<items.length;){
      let end=first+1;
      while(items[end]?.stage===items[first].stage)end++;
      const stage=items.slice(first,end);
      items.splice(first,stage.length,...stage.filter(q=>q.type!=='match'),...stage.filter(q=>q.type==='match'));
      first=end;
    }
  }
  return pos < items.length ? {...run,items,history,pos,graded:hasLegacyGrade?null:run.graded} : null;
}
export function record(prev, q, ok, helped, now = Date.now()) {
  const current = prev[keyOf(q)];
  const step = ok ? Math.min(5, (current?.step || 0) + (helped ? 0 : 1)) : 0;
  return { ...prev, [keyOf(q)]: { id: q.id, type: q.type, e: q.e, step, wrong: !ok,
    due: now + [0,1,3,7,14,30][step] * 86400000, tries: (current?.tries || 0) + 1,
    hits: (current?.hits || 0) + Number(ok) } };
}
export function session(mode, g, stats = {}, id, offset = Math.floor(Math.random()*5)) {
  const batch = subset(g);
  const card = (w, type, i = 0) => ({ id:w.id, type, e:(i+offset)%5 });
  let items;
  if (mode === 'learn') {
    items = batch.flatMap((w,i) => [card(w,'intro'),card(w, ['meaning','context','translate','meaning','translate'][i])]);
    items.push(...shuffle(batch).map((w,i) => card(w,['listen','read','order','fill','hear'][i],1)),card(batch[0],'match'));
  } else if (mode === 'exam') {
    items = shuffle(words).map((w,i) => card(w,['meaning','listen','context','translate','order','hear','fill','read','dictate','repeat'][i%10],i));
  } else if (mode === 'review') {
    items = due(stats).slice(0,15).map(x => ({id:x.id,type:x.type,e:(x.e+1)%5}));
    if (!items.length) items = shuffle(batch).map(w=>card(w,'meaning'));
  } else if (mode === 'match') items = [card(batch[0],'match')];
  else if (mode === 'story') {
    const [cue, c, answer, a] = dialogues[g];
    items = ['story','role'].map(type=>({type,id:answer,e:a-1,cue,c:c-1}));
  } else if (mode === 'sentence') {
    items = [card(findWord(id),'read'),card(findWord(id),'repeat'),card(findWord(id),'respond')];
  } else if (mode === 'focus') {
    items = ['meaning','context','listen','order','read','dictate','repeat'].map((type,i)=>card(findWord(id),type,i));
  } else {
    const types = {listen:['hear','listen','dictate'],speak:['read','repeat','respond'],write:['fill','order','dictate']}[mode];
    items = types.flatMap((type,i) => shuffle(batch).map(w => card(w,type,i)));
  }
  return {mode,g,items,pos:0,ok:0,misses:[]};
}
export function exercise(q,course=lesson33) {
  const {words,routes}=course;
  const w = words[q.id-1], e = w.examples[q.e];
  if(q.type==='listen')return {w,e,correct:e.ja};
  const exampleFor = word => word.examples?.[
    q.through&&q.type==='context'&&word!==w?routes[word.id-1][0]:q.e
  ]??word.examples?.[0];
  const pick = x => {
    const ex = exampleFor(x);
    switch (q.type) {
      case 'meaning': return x.meaning;
      case 'context': return ex.vi;
      case 'fill': return ex.target;
      case 'story': return ex.ja;
      default: return x.word;
    }
  };
  const correct = pick(w);
  const choices = new Map();
  const through=q.through??(q.stage+1)*10;
  const pool=q.stage===undefined?words:words.slice(0,through);
  const nearby=shuffle(pool.slice(Math.floor((q.id-1)/5)*5,Math.floor((q.id-1)/5)*5+5));
  const fallback=['meaning','translate'].includes(q.type)?previousLessonChoices:[];
  const meaningKey = meaning => meaning.trim().toLocaleLowerCase('vi');
  const displayedMeanings = new Set();
  for (const option of [w,...nearby,...pool,...fallback]) {
    const key = meaningKey(option.meaning);
    if(q.type==='translate'&&option!==w&&key===meaningKey(w.meaning))continue;
    if(q.type==='meaning'&&displayedMeanings.has(key))continue;
    const value=pick(option), ex=exampleFor(option);
    if(choices.has(value))continue;
    const annotated=q.type==='fill'?rubySlice(ex.ruby,ex.ja.indexOf(value),value.length):
      q.type==='story'?ex.ruby:value===option.word?option.ruby:value;
    choices.set(value,annotated);
    displayedMeanings.add(key);
    if(choices.size===4)break;
  }
  if(q.through && q.type==='context' && choices.size<4){
    for(const example of w.examples){
      choices.set(example.vi,example.vi);
      if(choices.size===4)break;
    }
  }
  const parts = shuffle(e.parts.map((_,i)=>i));
  if (parts.every((x,i)=>x===i)) parts.push(parts.shift());
  return { w, e, correct, options:shuffle([...choices.keys()]),annotations:Object.fromEntries(choices),parts };
}
