import { useContext, useEffect, useRef, useState } from 'react';
import { Sound, useSound, Icon, Listen, Recorder } from './PracticeAudio.jsx';
import { guidedSession, resolveGuidedReview, isStudyCard, alternateGuidedExample, lesson33, pairWords, prompts, dialogues, listenTypes, speakTypes,
  skill, due, record, exercise, matches, shuffle, rubySlice, optionAudio, updateSavedRun } from './practice33.js';
import { assessHeadword, assessSpeech, defaultSpeechLevel, levels, speechPhrases } from './speech33.js';
import KanaAnswer from './KanaAnswer.jsx';
import { useVocabularyProgress } from './useVocabularyProgress.js';
import fox from './practice33-art.svg';
import vocabularyMarks from './practice-word-marks.json';
import './practice33.css';

const skills = {meaning:'Nghĩa', listen:'Nghe', speak:'Nói', write:'Viết'};
const dateKey = d => [d.getFullYear(), d.getMonth()+1, d.getDate()].join('-');
function streak(days) {
  const d = new Date();
  if (!days[dateKey(d)]) d.setDate(d.getDate()-1);
  let count=0;
  while (days[dateKey(d)]) {count++;d.setDate(d.getDate()-1);}
  return count;
}
function Furigana({prefs,change}) {
  return <button type="button" className="v33-furi" aria-pressed={prefs.ruby}
    onClick={()=>change({ruby:!prefs.ruby})}><i aria-hidden="true"/>Furigana</button>;
}
function Ruby({text,enabled}) {
  if(!enabled)return text.replace(/\{[^}]+\}/g,'');
  return text.split(/([一-龯々]+\{[^}]+\})/gu).map((fragment,i)=>{
    if(!(i%2))return fragment;
    const [base,reading]=fragment.slice(0,-1).split('{');
    return <ruby key={i}>{base}<rt>{reading}</rt></ruby>;
  });
}
function Japanese({ex,ruby,word}) {
  const sound=useContext(Sound);
  const [selection,setSelection]=useState(null);
  const selected=selection?.sentence===ex.ja?selection:null;
  const boundaries=[0];
  for(const [,kanji,char] of ex.ruby.matchAll(/([一-龯々]+)\{[^}]+\}|(.)/gu)){
    boundaries.push(boundaries.at(-1)+(kanji||char).length);
  }
  const targetStart=ex.ja.indexOf(ex.target);
  const start=boundaries.filter(offset=>offset<=targetStart).at(-1);
  const end=boundaries.find(offset=>offset>=targetStart+ex.target.length);
  const known=(vocabularyMarks[ex.ja]??[]).filter(([from,to])=>boundaries.includes(from)&&boundaries.includes(to));
  const compound=known.some(([from,to])=>from<=start&&to>=end&&(from<start||to>end));
  const marks=compound?known:known.filter(([from,to])=>targetStart<0||to<=start||from>=end);
  if(targetStart>=0&&!compound)marks.push([start,end,word?.meaning]);
  marks.sort(([a],[b])=>a-b);
  const pieces=[];
  let offset=0;
  for(const [from,to,meaning] of marks){
    if(from<offset)continue;
    if(from>offset)pieces.push(<Ruby key={offset} text={rubySlice(ex.ruby,offset,from-offset)} enabled={ruby}/>);
    const surface=ex.ja.slice(from,to), annotated=rubySlice(ex.ruby,from,to-from);
    const reading=annotated.replace(/[一-龯々]+\{([^}]+)\}/gu,'$1');
    const expanded=selected?.from===from;
    pieces.push(<button key={'word-'+from} type="button" className="v33-keyword v33-link"
      disabled={sound.recording} aria-label={'Nghe và xem nghĩa '+surface} aria-expanded={expanded}
      onClick={()=>{
        setSelection({sentence:ex.ja,from,surface,reading,meaning});
        sound.stop();
        sound.playTile(surface);
      }}><Ruby text={annotated} enabled={ruby}/></button>);
    offset=to;
  }
  if(offset<ex.ja.length)pieces.push(<Ruby key={offset} text={rubySlice(ex.ruby,offset,ex.ja.length-offset)} enabled={ruby}/>);
  return <span className="v33-gloss-line" onKeyDown={event=>{if(event.key==='Escape')setSelection(null);}}>
    <span className="v33-ja" lang="ja">{pieces}</span>
    {selected?.meaning&&<span className="v33-gloss" role="status">
      <b lang="ja">{selected.surface}{selected.reading!==selected.surface?'（'+selected.reading+'）':''}</b>
      <span>{selected.meaning}</span>
      <button type="button" className="v33-link" aria-label="Đóng nghĩa" onClick={()=>setSelection(null)}><Icon name="close" size={15}/></button>
    </span>}
  </span>;
}

function ExampleTapHint() {
  return <p className="v33-tap-hint"><small>Bấm vào từ gạch chân để nghe và xem nghĩa.</small></p>;
}

function Examples({w,prefs,change,star,stars,compact=false,initial=0}) {
  const [n,setN]=useState(initial);
  const [flipped,setFlipped]=useState(!compact);
  const sound=useContext(Sound);
  const example=(ex,i)=>{
    const key=w.id+'-'+i;
    return <div className="v33-sentence" key={i}>
      <div><Japanese ex={ex} ruby={prefs.ruby} word={w}/>{prefs.vi&&<p>{ex.vi}</p>}</div>
      <div className="v33-row">
        <Listen w={w} ex={ex}/><Listen w={w} ex={ex} slow label="Chậm"/>
        <button type="button" className="v33-save" aria-label="Lưu câu" aria-pressed={stars.includes(key)} onClick={()=>star(key)}><Icon name="star" size={19}/></button>
      </div>
    </div>;
  };
  return <>
    <div className="v33-word"><b lang="ja"><Ruby text={w.ruby} enabled={prefs.ruby}/></b><Listen big w={w}/></div>
    <div className="v33-center">
      {flipped?<><h3>{w.meaning}</h3><p>{w.note}</p></>:<button onClick={()=>setFlipped(true)}>Lật thẻ xem nghĩa</button>}
    </div>
    <div className="v33-bar">
      <b>Ví dụ {compact?(n+1)+' / '+w.examples.length:'· '+w.examples.length+' câu'}</b>
      <div className="v33-row">{!compact&&<Furigana {...{prefs,change}}/>}
        <button aria-pressed={prefs.vi} onClick={()=>change({vi:!prefs.vi})}>Nghĩa Việt</button></div>
    </div>
    <ExampleTapHint/>
    {compact?<>{example(w.examples[n],n)}
      <div className="v33-dots">{w.examples.map((_,i)=><button key={i} aria-label={'Ví dụ '+(i+1)} aria-pressed={n===i}
        onClick={()=>{sound.stop();setN(i);}}>{i+1}</button>)}</div></>:w.examples.map(example)}
  </>;
}

function Pairing({batch,done,ruby}) {
  const sound=useContext(Sound);
  const [selected,select]=useState(null);
  const [right]=useState(()=>shuffle(batch));
  const [pairs,setPairs]=useState([]);
  const [miss,setMiss]=useState([]);
  const [message,setMessage]=useState('');
  function choose(w,side) {
    if(!selected||selected.side===side){
      const cancel=selected?.id===w.id;
      select(cancel?null:{side,id:w.id});
      setMessage('');
      if(side==='ja'&&!cancel&&sound.auto)sound.play(w);
      else sound.stop();
      return;
    }
    const correct=selected.id===w.id;
    sound.feedback(correct,side==='ja'?{word:w}:null);
    if(!correct) {
      const first=batch.find(word=>word.id===selected.id);
      setMessage(side==='vi'?'Chưa khớp. Hãy chọn lại nghĩa cho '+first.word+'.':'Chưa khớp. Hãy chọn lại từ cho “'+first.meaning+'”.');
      setMiss([...miss,selected.id]);
      return;
    }
    setPairs([...pairs,w.id]);select(null);setMessage('Đúng rồi!');
    if(pairs.length===batch.length-1)done(miss.length===0,miss);
  }
  return <>
    <div className="v33-pairs">{['ja','vi'].map(side=><div key={side}>
      {(side==='ja'?batch:right).map(w=><button key={w.id} lang={side}
        className={pairs.includes(w.id)?'matched':''} disabled={pairs.includes(w.id)}
        aria-pressed={selected?.side===side&&selected.id===w.id} onClick={()=>choose(w,side)}>
        <span>{side==='ja'?<Ruby text={w.ruby} enabled={ruby}/>:w.meaning}</span>
      </button>)}
    </div>)}</div>
    {pairs.length<batch.length&&<p role="status" className={message&&!selected?'v33-pair-success':''}>
      {message||(selected?selected.side==='ja'?'Chọn nghĩa tiếng Việt.':'Chọn từ tiếng Nhật.':'Bạn có thể chọn từ hoặc nghĩa trước.')}
    </p>}
  </>;
}

function Comparison({assessment,w,e,attempts,pauses}) {
  const sound=useContext(Sound);
  const {ok,score,label,caution,phrases,complete,repaired}=assessment;
  return <div role="status" className={'v33-feedback v33-comparison '+(ok?'good':'near')}>
    <div className="v33-bar"><b>{label} · {score}%</b><small>Độ khớp theo nhận dạng</small></div>
    <div className="v33-phrase-list">
      {phrases.map((phrase,index)=><button type="button" className={'v33-phrase '+phrase.tone} key={index}
        onClick={()=>sound.playTile(phrase.ja)} disabled={sound.recording}
        aria-label={'Nghe '+phrase.ja+' · '+({good:'Khớp tốt',near:'Gần đúng',missing:'Chưa nghe đủ'}[phrase.tone])}>
        <strong lang="ja">{phrase.kana}</strong>
        {phrase.tone!=='good'&&<small lang={phrase.heard?'ja':'vi'}>{phrase.heard||'Chưa nghe rõ'}</small>}
      </button>)}
    </div>
    <p>{complete?'Máy nhận dạng đủ các cụm.':'Hãy đọc rõ cả những cụm máy chưa nghe đủ.'} {caution}</p>
    {repaired&&<small>Đã tính phần đọc lại và bỏ tiếng đệm nhận diện được.</small>}
    {pauses>0&&<small>Bạn có thể nghỉ giữa các cụm. Khoảng nghỉ không làm giảm điểm.</small>}
    {!ok&&attempts>=3&&<small>Đã lưu câu này để ôn lại.</small>}
    <div className="v33-row"><Listen w={w} ex={e} label="Nghe mẫu"/><Listen w={w} ex={e} slow label="Nghe chậm"/></div>
  </div>;
}

function PhrasePractice({e,threshold,done,ruby,vocabulary,w}) {
  const sound=useContext(Sound);
  const panel=useRef(null);
  useEffect(()=>{ panel.current?.scrollIntoView({block:'nearest'}); },[]);
  const phrases=speechPhrases(e);
  const [index,setIndex]=useState(0);
  const [feedback,setFeedback]=useState(null);
  const [misses,setMisses]=useState(0);
  const phrase=phrases[index];
  const shortPhrase=!!phrase&&Array.from(phrase.kana.replace(/[、。！？\s]/gu,'')).length<=7;
  const assess=text=>{
    const result=assessSpeech(text,phrase,threshold,vocabulary);
    return shortPhrase?{...result,ok:result.ok&&result.score===100}:result;
  };
  function checkPhrase(text){
    const result=assess(text);
    setFeedback({text,result});
    if(!result.ok)setMisses(count=>count+1);
  }
  function nextPhrase(){
    sound.stop();
    setIndex(index+1);
    setFeedback(null);
    setMisses(0);
  }
  const listen=()=>{
    sound.stop();
    for(const part of phrases)sound.playTile(part.ja,undefined,700);
  };
  return <div className="v33-feedback" ref={panel}>
    <div className="v33-bar"><b>Luyện từng cụm · {Math.min(index+1,phrases.length)}/{phrases.length}</b>
      <button type="button" disabled={sound.recording} onClick={done}>Quay lại đọc cả câu</button></div>
    {phrase?<div className="v33-center">
      <div className="v33-ja" lang="ja"><Ruby text={phrase.ruby} enabled={ruby}/></div>
      <p lang="ja">{phrase.kana}</p>
      <div className="v33-listen"><button type="button" disabled={sound.recording} onClick={()=>sound.playTile(phrase.ja)}>Nghe cụm mẫu</button></div>
      <Recorder key={index} assess={assess} onText={checkPhrase} shortPhrase={shortPhrase} disabled={!!feedback?.result.ok}/>
      {feedback&&<div role="status">
        <p>{feedback.result.ok?'Đã đạt cụm này.':shortPhrase?'Máy chưa nhận ra cụm ngắn này.':
          feedback.result.caution||'Thử đọc lại cụm này.'}</p>
        <small>Máy nghe được <span lang="ja">{feedback.text}</span></small>
      </div>}
      {(feedback?.result.ok||misses>=2)&&<button onClick={nextPhrase} disabled={sound.recording}>
        {index+1===phrases.length?'Chuẩn bị ghép cả câu':feedback?.result.ok?'Cụm tiếp theo':'Tập cụm tiếp theo'}</button>}
    </div>:<div className="v33-center"><Japanese ex={e} ruby={ruby} word={w}/><p>{e.vi}</p>
      <button type="button" onClick={listen}>Nghe cả câu theo cụm</button></div>}
  </div>;
}

function HeadwordPractice({word,threshold,vocabulary}) {
  const sound=useContext(Sound);
  const [attempt,setAttempt]=useState(null);
  const assess=text=>assessHeadword(text,word,threshold,vocabulary);
  function recognize(text) {
    const result=assess(text);
    if(!result)return;
    setAttempt({text,result});
    sound.feedback(result.ok);
  }
  return <div className="v33-center">
    <Recorder label="Đọc lại từ này" assess={assess} onText={recognize}/>
    {attempt&&<div role="status" className={'v33-feedback '+(attempt.result.ok?'good':'near')}>
      <b>{attempt.result.label} · {attempt.result.score}%</b>
      <p>Máy nghe được <span lang="ja">{attempt.text}</span></p>
      {!attempt.result.ok&&<p>{attempt.result.caution||'Nghe lại từ mẫu rồi thử đọc lại nhé.'}</p>}
    </div>}
  </div>;
}

function Question({course,run,finish,score,back,reviewing,prefs,change,stars,star}) {
  const sound=useContext(Sound);
  const q=run.items[run.pos], type=q.type;
  const batch=q.type==='match'?pairWords(q,course):null;
  const [{w,e,correct,options,parts,annotations}]=useState(()=>({...exercise(q,course),...run.graded?.layout}));
  const [picked,setPicked]=useState(run.graded?.picked||'');
  const [help,setHelp]=useState(false);
  const [hint,setHint]=useState(false);
  const [order,setOrder]=useState(run.graded?.order||[]);
  const [result,setResult]=useState(run.graded||null);
  const [typing,setTyping]=useState(run.graded?.typing||false);
  const [heard,setHeard]=useState(false);
  const threshold=prefs.threshold??defaultSpeechLevel;
  const [coached,setCoached]=useState(false);
  const [manualCoach,setManualCoach]=useState(false);
  const speech=speakTypes.includes(type);
  const listening=listenTypes.includes(type);
  const listenOrder=type==='listenOrder';
  const ordering=type==='order'||listenOrder;
  const example=type==='example'||type==='exampleRead';
  const cue=q.cue?course.words[q.cue-1]:w;
  const ex=q.cue?cue.examples[q.c]:type==='hear'?null:e;
  const checked=reviewing||result!==null;
  const [showPairs]=useState(type==='match'&&!checked);
  const active=sound.playing;
  const previousPlayback=useRef(sound.finishedPlayback);
  const [heardWhole,setHeardWhole]=useState(false);
  useEffect(()=>{
    const completed=sound.finishedPlayback;
    if(completed!==previousPlayback.current&&completed?.key===w.id+'-'+e.clip)setHeardWhole(true);
  },[sound.finishedPlayback,w,e]);
  useEffect(()=>{if(active===cue.id+'-'+(ex?.clip||0))setHeard(true);},[active,cue,ex]);
  const isText=typing||type==='dictate';
  const intro=isStudyCard(type);
  const choice=!intro&&!speech&&!isText&&type!=='match'&&!ordering;
  // A question is keyed by its position. Don't replay when its controls re-render.
  useEffect(()=>{
    if(checked||prefs.auto===false)return;
    const handle=setTimeout(()=>{
      if(type==='intro'||type==='meaning')sound.play(w);
      else if(listening||q.cue||example||['read','context'].includes(type))sound.play(cue,ex);
    },60);
    return ()=>clearTimeout(handle);
  },[checked]);
  function submit(ok,extra={}) {
    if(checked)return;
    if(type!=='match'&&!ordering)sound.feedback(ok,choice?optionAudio(q,extra.picked,course):null);
    const response={ok,typing,help:help||!!run.attempts,...extra};
    setResult(response);
    score(response);
  }
  function choose(value) {
    if(checked)return;
    setPicked(value);
    submit(value===correct,{picked:value,layout:{options,annotations}});
  }
  function append(i) {
    if(checked||order.includes(i))return;
    setOrder([...order,i]);
    sound.stop();
    sound.playTile(e.parts[i]);
  }
  function gradeOrder() {
    if(checked||order.length!==parts.length)return;
    const correct=matches(order.map(i=>e.parts[i]).join(''),e);
    sound.feedback(correct,{word:w,ex:e},{alwaysRead:true});
    submit(correct,{order,layout:{parts}});
  }
  const chunk=i=><Ruby text={rubySlice(e.ruby,e.parts.slice(0,i).join('').length,e.parts[i].length)} enabled={prefs.ruby}/>;
  const blank=e.ja.indexOf(e.target);
  const last=run.pos===run.items.length-1;
  const next=()=>{sound.stop();finish();};
  const comparison=result?.threshold && assessSpeech(result.picked,e,result.threshold,course.words);
  const retry=speech&&!reviewing&&result&&!result.ok;
  const autoCoach=threshold===70?2:threshold===85?3:Infinity;
  const phrasePractice=!reviewing&&!typing&&speech&&(manualCoach||(!coached&&comparison&&!result.ok&&run.attempts>=autoCoach));
  const assess=text=>assessSpeech(text,e,threshold,course.words);
  function retrySentence(){
    sound.stop();setResult(null);setPicked('');setHelp(true);
  }
  function recognize(text,{pauses=0}={}){
    if(!text)return;
    const assessment=assess(text);
    submit(assessment.ok,{picked:text,threshold,pauses,near:!assessment.ok&&assessment.score>=threshold-10});
  }
  const reveal=()=>{setHint(!hint);setHelp(true);};
  const feedback=(result||reviewing)&&!intro;
  const sentence=['context','listen','fill','story','dictate'].includes(type)||speech||ordering;
  return <>
    <div className="v33-question">
      <div className="v33-caption"><div className="v33-eyebrow">{q.retry||q.review?'Ôn lại':'Chặng '+(q.stage+1)} · {type==='match'?batch.length+' cặp':type==='intro'?'Thẻ từ':example?'Ví dụ':skills[skill(type)]}</div>
        <Furigana {...{prefs,change}}/></div>
      <h2>{prompts[type]}</h2>
      {type==='intro'&&(q.through?<div className="v33-center">
        <div className="v33-word"><b lang="ja"><Ruby text={w.ruby} enabled={prefs.ruby}/></b><Listen big w={w}/></div>
        <h3>{w.meaning}</h3><p>{w.note}</p>
      </div>:<Examples {...{w,prefs,change,stars,star}} compact initial={q.e}/>)}
      {type==='intro'&&!reviewing&&<HeadwordPractice word={w} threshold={threshold} vocabulary={course.words}/>}
      {example&&<div className="v33-center">
        <Japanese ex={e} ruby={prefs.ruby} word={w}/><p>{e.vi}</p>
        <ExampleTapHint/>
        <div className="v33-listen"><Listen w={w} ex={e} label="Nghe mẫu"/><Listen w={w} ex={e} slow label="Nghe chậm"/>
          <button aria-label="Lưu câu" aria-pressed={stars.includes(w.id+'-'+q.e)} onClick={()=>star(w.id+'-'+q.e)}><Icon name="star" size={19}/></button>
        </div>
      </div>}
      {showPairs&&<Pairing batch={batch} ruby={prefs.ruby} done={(ok,miss)=>submit(ok,{miss})}/>}
      {['meaning','translate'].includes(type)&&<div className="v33-word">
        <b lang={type==='translate'?'vi':'ja'}>{type==='translate'?w.meaning:<Ruby text={w.ruby} enabled={prefs.ruby}/>}</b>
        {type!=='translate'&&<Listen w={w}/>}</div>}
      {type==='context'&&<><div className="v33-word"><Japanese ex={e} ruby={prefs.ruby} word={w}/><Listen w={w} ex={e}/></div>
        <ExampleTapHint/></>}
      {q.cue&&<p>{dialogues[run.g][3]}</p>}
      {(listening||q.cue)&&<div className="v33-listen">
        <Listen w={cue} ex={ex} big label={heard?'Nghe lại':'Nghe mẫu'}/>
        <Listen w={cue} ex={ex} slow label="Nghe chậm"/>
        {!checked&&!listenOrder&&<button onClick={reveal}>{hint?'Ẩn chữ':'Xem gợi ý'}</button>}
      </div>}
      {hint&&!checked&&(listening||q.cue)&&<div className="v33-center">{ex?<Japanese ex={ex} ruby={prefs.ruby} word={cue}/>:w.reading}</div>}
      {type==='fill'&&<div className="v33-center"><div lang="ja" className="v33-ja">
        <Ruby text={rubySlice(e.ruby,0,blank)} enabled={prefs.ruby}/> ＿＿＿ <Ruby text={rubySlice(e.ruby,blank+e.target.length,e.ja.length)} enabled={prefs.ruby}/>
      </div><p>{e.vi}</p></div>}
      {ordering&&<>
        {!listenOrder&&<p className="v33-translation">{e.vi}</p>}
        {listenOrder&&!heardWhole&&!checked?<p className="v33-center">Nghe hết câu để mở các cụm cần sắp xếp.</p>:<>
          <div className="v33-tray" lang="ja">{order.length?order.map(i=><button key={i} disabled={checked} onClick={()=>setOrder(order.filter(j=>j!==i))}><span>{chunk(i)}</span> ×</button>):'Chọn các cụm từ theo đúng thứ tự'}</div>
          <div className="v33-listen" lang="ja">{parts.map(i=><button key={i} disabled={checked||order.includes(i)} onClick={()=>append(i)}><span>{chunk(i)}</span></button>)}</div>
        </>}
      </>}
      {choice&&<div className="v33-options">{options.map((opt,i)=><button key={opt} aria-pressed={picked===opt}
        className={checked&&opt===correct?'right':checked&&opt===picked?'wrong':''}
        disabled={checked} onClick={()=>choose(opt)}><span>{i+1}</span><span><Ruby text={annotations[opt]} enabled={prefs.ruby}/></span>
        {checked&&(opt===correct||opt===picked)&&<Icon name={opt===correct?'check':'close'} size={18}/>}</button>)}</div>}
      {speech&&<>
        {type==='read'&&<div className="v33-center"><Japanese ex={e} ruby={prefs.ruby} word={w}/><p>{e.vi}</p>
          <div className="v33-listen"><Listen w={w} ex={e} label="Nghe mẫu"/><Listen w={w} ex={e} slow label="Nghe chậm"/></div></div>}
        {['respond','role'].includes(type)&&<p className="v33-translation">{e.vi}</p>}
        {!typing&&!reviewing&&<Recorder assess={assess} onText={recognize} label={example?'Đọc câu ví dụ':undefined}
          onSelf={()=>setResult({self:true})} disabled={checked||phrasePractice}/>}
        {!checked&&!sound.recording&&!phrasePractice&&<div className="v33-listen">
          {!typing&&<button onClick={()=>{sound.stop();setManualCoach(true);}}>Luyện từng cụm</button>}
          <button onClick={()=>{setTyping(!typing);setPicked('');}}>{typing?'Dùng mic':'Gõ thay vì nói'}</button>
        </div>}
      </>}
      {isText&&<form id="v33-answer" className="v33-input" onSubmit={event=>{event.preventDefault();if(picked.trim())submit(matches(picked,e),{picked});}}>
        <KanaAnswer value={picked} onValue={setPicked} disabled={checked} aria-label="Nhập câu tiếng Nhật" placeholder="Nhập câu tiếng Nhật…"/></form>}
    </div>
    {comparison?<div>
      {type==='listen'&&<div className="v33-center"><Japanese ex={e} ruby={prefs.ruby} word={w}/>{result.ok&&<p>{e.vi}</p>}</div>}
      <Comparison assessment={comparison} w={w} e={e} attempts={run.attempts} pauses={result.pauses}/>
    </div>:feedback&&<div role="status" className={'v33-feedback '+(result?.ok?'good':!result||result.skipped||result.self?'':'bad')}>
      <b>{!result?'Đáp án mẫu':result.skipped?'Đã bỏ qua':result.self?'Đối chiếu với câu mẫu':result.ok?(speech&&!typing?'Câu nhận dạng khớp với mẫu!':'Chính xác!'):speech&&!typing?'Máy nghe khác câu mẫu':type==='match'?'Đã ghép đủ, hãy ôn lại các cặp nhầm':'Cùng xem lại nhé'}</b>
      {type!=='match'&&<div className="v33-sentence"><div>
        {sentence?<><Japanese ex={e} ruby={prefs.ruby} word={w}/><p>{e.vi}</p></>:<p><Ruby text={w.ruby} enabled={prefs.ruby}/> · {w.meaning}</p>}
        {!result?.ok&&<p>{w.note}</p>}</div>
        <Listen w={w} ex={sentence?e:null}/></div>}
    </div>}
    {phrasePractice&&<PhrasePractice {...{e,threshold,w}} vocabulary={course.words} ruby={prefs.ruby}
      done={()=>{setCoached(true);setManualCoach(false);retrySentence();}}/>}
    <div className="v33-bar footer">
      <div className="v33-row">
        {back&&<button disabled={sound.recording} onClick={back}>← Câu trước</button>}
      </div>
      {retry?(phrasePractice?null:<div className="v33-row">
        {!typing&&<button onClick={()=>setManualCoach(true)}>Luyện từng cụm</button>}
        <button className="v33-primary" onClick={retrySentence}>{typing?'Gõ lại':'Nói lại'}</button>
      </div>)
        :intro||checked?<button className="v33-primary" onClick={next} disabled={sound.recording}>{last&&!reviewing?'Xem kết quả':'Tiếp tục'} <Icon name="next"/></button>
        :ordering?<button className="v33-primary" onClick={gradeOrder} disabled={order.length!==parts.length}>Tiếp tục <Icon name="next"/></button>
        :isText&&<button className="v33-primary" type="submit" form="v33-answer" disabled={!picked.trim()}>Gửi câu</button>}
    </div>
  </>;
}

function normalizeProgress(value,course) {
  const defaults={ stats:{},guidedDone:false,days:{},runs:{},stars:[],prefs:{ruby:true,vi:true,rate:1} };
  try {
    const stored={...defaults,...value,prefs:{...defaults.prefs,...value?.prefs}};
    const runs=Object.entries(stored.runs).map(([id,run])=>[id,updateSavedRun(run,course)]);
    return {...stored,runs:Object.fromEntries(runs.filter(([,run])=>run))};
  } catch{return defaults;}
}
function load(key,course) {
  try{return normalizeProgress(JSON.parse(localStorage.getItem(key)),course);}
  catch{return normalizeProgress(null,course);}
}
function progressLabel(state,lesson) {
  const run=state?.runs?.guided;
  const question=run?.items?.[run.pos];
  if(question)return 'Chặng '+(question.stage+1)+' · bước '+(run.pos+1)+' của bài';
  return state?.guidedDone?'Đã hoàn thành Bài '+lesson:'Chưa bắt đầu Bài '+lesson;
}
export default function Practice33({toolbar,table,volume,setVolume,account,lesson=33,course=lesson33}) {
  const {words,stages,batches}=course;
  const findWord=id=>words[id-1];
  const key='jp-'+lesson+'-v1-'+account;
  const [state,set]=useState(()=>load(key,course));
  const {prefs,stats,guidedDone,runs,days,stars}=state;
  const [tab,setTab]=useState('study');
  const [detail,open]=useState(null);
  const [mode,setMode]=useState('');
  const [summary,setSummary]=useState(null);
  const [reviewIndex,setReviewIndex]=useState(null);
  const [filter,setFilter]=useState('');
  const [warning,setWarning]=useState('');
  const sound=useSound(volume,prefs);
  const dialog=useRef(null);
  const main=useRef(null);
  const sync=useVocabularyProgress(key,account,lesson,state,remote=>{
    sound.stop();
    setMode('');setReviewIndex(null);setSummary(null);
    set(normalizeProgress(remote,course));
  });
  const update=patch=>set(old=>({...old,...patch}));
  const change=patch=>{
    if('rate' in patch||'auto' in patch||'chime' in patch)sound.stop();
    update({prefs:{...prefs,...patch}});
  };
  const star=k=>update({stars:stars.includes(k)?stars.filter(x=>x!==k):[...stars,k]});
  useEffect(()=>{
    try{localStorage.setItem(key,JSON.stringify(state));}
    catch{setWarning('Trình duyệt không cho lưu tiến độ trên máy.');}
  },[state,key]);
  useEffect(()=>{
    if(!detail)return;
    dialog.current?.showModal();
    if(sound.auto)sound.play(detail);
  },[detail]);
  const runKey='guided';
  const run=runs[runKey];
  const playedRun=summary||run;
  const displayedRun=reviewIndex===null?run:{
    ...playedRun,pos:reviewIndex,graded:playedRun.history?.[reviewIndex],
  };
  const pending=due(stats);
  function scroll(){requestAnimationFrame(()=>main.current?.scrollIntoView({block:'start'}));}
  function leave(){sound.stop();setMode('');setSummary(null);setReviewIndex(null);scroll();}
  function begin() {
    sound.stop();
    const next=resolveGuidedReview(run||guidedSession(course),stats,course);
    update({runs:{...runs,[runKey]:next},guidedDone:false});
    setMode('learn');setSummary(null);setReviewIndex(null);scroll();
  }
  function back() {
    sound.stop();
    setReviewIndex((reviewIndex??playedRun.pos)-1);
    scroll();
  }
  function forward() {
    const next=reviewIndex+1;
    setReviewIndex(next<playedRun.pos?next:null);
    scroll();
  }
  function score(response) {
    if(run.graded && (!speakTypes.includes(run.items[run.pos].type)||run.graded.ok))return;
    const {ok,help,typing,miss}=response;
    const q=run.items[run.pos];
    let nextStats=stats;
    const items=[...run.items];
    const retry=speakTypes.includes(q.type)&&!ok;
    const attempts=(run.attempts||0)+Number(retry&&!typing);
    const misses=[...run.misses];
    const stageEnd=items.findIndex((item,index)=>index>run.pos&&(item.type==='match'||item.stage!==q.stage));
    const insert=Math.min(run.pos+3,stageEnd===-1?items.length:stageEnd);
    const responses=q.type==='match'?pairWords(q,course).map(w=>({...q,id:w.id,type:'meaning'})):[typing&&q.type!=='listen'?{...q,type:'order'}:
      q.type==='story'?{...q,type:'listen'}:q.type==='role'?{...q,type:'respond'}:q];
    for(const answer of responses) {
      const right=miss?!miss.includes(answer.id):ok;
      nextStats=record(nextStats,answer,right,help);
      if(!right){
        if(!misses.includes(answer.id))misses.push(answer.id);
        if(!retry&&!q.retry&&q.type!=='match'){
          const examples=findWord(answer.id).examples;
          const e=answer.through?alternateGuidedExample(answer.id,answer.e,course):(answer.e+1)%examples.length;
          const retryCard={...answer,e,retry:true};
          const support=answer.through&&stats[answer.id+':'+skill(answer.type)]?.wrong;
          items.splice(insert,0,...(support?[{...retryCard,type:'example'}]:[]),retryCard);
        }
      }
    }
    if(ok&&q.through&&run.nearSpeech&&!q.retry&&speakTypes.includes(q.type)){
      const examples=findWord(q.id).examples;
      const alternate=alternateGuidedExample(q.id,q.e,course);
      const e=examples[alternate].kana.length<=examples[q.e].kana.length?alternate:q.e;
      items.splice(insert,0,{...q,e,type:'read',retry:true});
    }
    const day=dateKey(new Date());
    const graded={...run,items,ok:run.ok+Number(ok),misses,attempts,
      nearSpeech:retry&&(run.nearSpeech||response.near),graded:retry?null:response};
    const savedKey=q.id+'-'+q.e;
    update({stats:nextStats,runs:{...runs,[runKey]:graded},
      ...(attempts===3&&retry&&!typing&&!stars.includes(savedKey)?{stars:[...stars,savedKey]}:{}),
      ...(ok?{days:{...days,[day]:true}}:{})});
  }
  function finish() {
    const {items,graded,pos}=run;
    if(!isStudyCard(items[pos].type)&&(!graded||(speakTypes.includes(items[pos].type)&&!graded.ok)))return;
    const history={...run.history};
    if(graded)history[pos]=graded;
    const next=resolveGuidedReview({...run,history,pos:pos+1,graded:null,attempts:0},stats,course);
    const remaining={...runs,[runKey]:next};
    const done=next.pos>=next.items.length;
    if(done){
      delete remaining[runKey];
      setSummary(next);
    }
    update({runs:remaining,guidedDone:done,...(done?{completedRun:next}:{})});
    scroll();
  }

  const current=run;
  const stageIndex=current?.items[current.pos]?.stage??(guidedDone?stages.length:0);
  const stage=stages[stageIndex];
  const saved=stars.map(k=>{const [id,i]=k.split('-').map(Number);return {w:findWord(id),i};});
  return <Sound.Provider value={sound}>
    <div className="v33" ref={main}>
      {!mode&&<>{toolbar}
        <div className="v33-tabs">
          {[['study','Lộ trình'],['table','Tra cứu'],['saved','Đã lưu'],['scores','Tiến độ']].map(([k,v])=>
            <button key={k} aria-pressed={tab===k} onClick={()=>{sound.stop();setTab(k);}}>{v}</button>)}
        </div></>}
      <div className="v33-top">
        {mode?<button aria-label="Thoát luyện tập" onClick={leave}><Icon name="close"/></button>:
          <div className="v33-row"><b>第{lesson}課</b><span>·</span> {words.length} từ <span>·</span> {words.reduce((count,word)=>count+word.examples.length,0)} ví dụ</div>}
        {mode&&displayedRun&&(()=>{
          const stage=displayedRun.items[displayedRun.pos].stage;
          const introduced=displayedRun.items.slice(0,displayedRun.pos).filter(q=>q.stage===stage&&q.type==='intro').length;
          return <><progress aria-label="Từ đã làm quen trong chặng" max={batches[stage].length} value={introduced}/><small>Chặng {stage+1}/5 · {introduced}/{batches[stage].length} từ</small></>;
        })()}
        <details className="v33-settings">
          <summary><Icon name="settings" size={18}/>Âm thanh</summary>
          <div><label className="v33-volume">
            <span>Âm lượng</span><span aria-hidden="true">{volume}%</span>
            <input type="range" min="0" max="100" value={volume} aria-label="Âm lượng" aria-valuetext={volume+'%'}
              onChange={e=>setVolume(e.target.valueAsNumber)}/>
          </label>
          <label>Tốc độ<select value={prefs.rate} onChange={e=>change({rate:Number(e.target.value)})}>
            {[0.6,0.8,1,1.2].map(x=><option key={x} value={x}>{x}×</option>)}</select></label>
          <label>Độ khó luyện nói<select value={prefs.threshold??defaultSpeechLevel} onChange={e=>change({threshold:Number(e.target.value)})}>
            {Object.entries(levels).map(([value,name])=><option key={value} value={value}>{name} · {value}%</option>)}</select></label>
          <label className="v33-check"><input type="checkbox" checked={prefs.auto!==false} onChange={e=>change({auto:e.target.checked})}/>Tự đọc đề và đáp án đúng</label>
          <label className="v33-check"><input type="checkbox" checked={prefs.chime!==false} onChange={e=>change({chime:e.target.checked})}/>Âm báo đúng / sai</label>
          <Listen w={words[0]} label={'Nghe thử · '+words[0].word}/>
          <button onClick={e=>e.currentTarget.closest('details').open=false}>Xong</button></div>
        </details>
      </div>
      {(warning||sound.status)&&<p role="alert">{sound.status||warning}</p>}
      {sync.status==='loading'&&<p role="status">Đang tải tiến độ từ tài khoản…</p>}
      {sync.status==='saving'&&<p role="status"><small>Đang đồng bộ tiến độ…</small></p>}
      {sync.status==='ready'&&sync.synced&&<p role="status"><small>Đã đồng bộ tiến độ.</small></p>}
      {sync.status==='offline'&&<p role="status">Đang học trên thiết bị này. Tiến độ sẽ đồng bộ khi kết nối lại.</p>}
      {!mode&&sync.guestImport&&<div className="v33-feedback">
        <p>Máy này có tiến độ Bài {lesson} từ lúc học với tư cách khách.</p>
        <button onClick={sync.importGuest}>Nhập tiến độ vào tài khoản</button>
      </div>}
      {sync.conflict&&<div className="v33-feedback near">
        <div role="alert"><b>Tiến độ trên hai thiết bị khác nhau.</b>
          <p>Chọn lượt học bạn muốn tiếp tục.</p>
          <p><small>Tài khoản · {progressLabel(sync.conflict.state,lesson)}</small></p>
          <p><small>Máy này · {progressLabel(state,lesson)}</small></p>
        </div>
        <div className="v33-row">
          <button onClick={()=>sync.resolve(true)}>Dùng tiến độ tài khoản</button>
          <button onClick={()=>sync.resolve(false)}>Đồng bộ tiến độ máy này</button>
        </div>
      </div>}
      {mode&&<div className="v33-shell">
        {summary&&reviewIndex===null?<div className="v33-result">
          <Icon name="exam" size={54}/><h2>Hoàn thành Bài {lesson}</h2>
          <p>{summary.ok} câu đúng / {summary.items.filter(q=>!isStudyCard(q.type)).length} câu</p>
          {summary.misses.length>0&&<p>Từng nhầm · {summary.misses.map(id=>findWord(id).word).join('、')}</p>}
          <div className="v33-listen"><button onClick={back}>← Câu trước</button><button onClick={leave}>Về bài học</button>
            <button onClick={begin}>Học lại từ đầu</button>
          </div></div>:
        <Question course={course} key={runKey+'-'+displayedRun.pos} run={displayedRun} reviewing={reviewIndex!==null}
          back={displayedRun.pos>0?back:null} finish={reviewIndex===null?finish:forward}
          {...{score,prefs,change,stars,star}}/>}
      </div>}
      {!mode&&tab==='study'&&<>
        <div className="v33-hero">
          <div><div className="v33-kicker">BÀI {lesson} · {guidedDone?'ĐÃ HOÀN THÀNH':'CHẶNG '+(stageIndex+1)+' / 5'}</div>
            <h2>{stage?.title||'Từ vựng Bài '+lesson}</h2>
            <p>{guidedDone?'Đã học qua cả 5 chặng':stage.detail}</p>
            <button className="v33-primary" onClick={begin} disabled={sync.status==='loading'||!!sync.conflict}>{current?'Học tiếp':guidedDone?'Học lại từ đầu':'Bắt đầu học'}<Icon name="next"/></button>
          </div>
          <img src={fox} alt=""/>
        </div>
        <ol className="v33-route" aria-label={'Lộ trình Bài '+lesson}>
          {stages.map(({title,detail},index)=>{
            const complete=index<stageIndex;
            const active=index===stageIndex;
            return <li key={title} data-state={complete?'done':active?'current':'locked'} aria-current={active?'step':undefined}>
              <span className="v33-stage-number">{complete?<Icon name="check" size={20}/>:index+1}</span>
              <div><h3>{title}</h3><p>{detail}</p></div>
              <small>{complete?'Đã hoàn thành':active?'Chặng hiện tại':'Chưa mở'}</small>
            </li>;
          })}
        </ol>
        <div className="v33-bar"><small>{stageIndex}/5 chặng hoàn thành · Chuỗi học {streak(days)} ngày</small>
          <button onClick={()=>setTab('table')}>Tra cứu {words.length} từ</button></div>
      </>}
      {!mode&&tab==='table'&&<div className="v33-table">
        <input type="search" placeholder="Tìm theo kanji, kana hoặc nghĩa…" aria-label="Tìm từ" value={filter} onChange={e=>setFilter(e.target.value)}/>
        {table({lookup:entry=>words.find(w=>(w.sourceReading??w.reading)===entry.reading&&
          (w.sourceKanji===undefined||w.sourceKanji===entry.kanji)),play:sound.play,open,filter})}
      </div>}
      {!mode&&tab==='scores'&&<>
        <h2>Tiến độ của bạn</h2><p>{stageIndex}/5 chặng · {streak(days)} ngày liên tiếp · {pending.length} lượt đến hạn · Lưu trên thiết bị này</p>
        <div className="v33-metrics">{Object.entries(skills).map(([id,name])=>{
          const scores=Object.values(stats).filter(x=>skill(x.type)===id);
          return <div key={id}><b>{name}</b><p>{scores.reduce((n,x)=>n+x.hits,0)}/{scores.reduce((n,x)=>n+x.tries,0)} đúng</p>
            <progress max={words.length} value={scores.length}/><small>Đã thử {scores.length}/{words.length} từ</small></div>;
        })}</div>
        <div className="v33-bar"><h3>Từ đến hạn ôn</h3></div>
        {pending.length===0?<p>Chưa có từ đến hạn. Các từ đã học sẽ xuất hiện lại trong lộ trình.</p>:pending.map(x=>
          <button key={x.id+x.type} onClick={()=>open(findWord(x.id))}>{findWord(x.id).word} · {skills[skill(x.type)]}</button>)}
      </>}
      {!mode&&tab==='saved'&&<><div className="v33-bar"><h2>Câu đã lưu · {stars.length}</h2><Furigana {...{prefs,change}}/></div>
        {!saved.length&&<p>Nhấn ngôi sao cạnh câu ví dụ để lưu lại ở đây.</p>}
        {saved.map(({w,i})=><div className="v33-sentence" key={w.id+'-'+i}>
          <div><Japanese ex={w.examples[i]} ruby={prefs.ruby} word={w}/><p>{w.examples[i].vi}</p></div>
          <div className="v33-row"><Listen w={w} ex={w.examples[i]}/><button onClick={()=>open(w)}>Xem từ</button>
            <button aria-label="Bỏ lưu" onClick={()=>star(w.id+'-'+i)}><Icon name="close"/></button></div></div>)}</>}
      {detail&&<dialog className="v33-modal" ref={dialog} aria-label={'Ví dụ '+detail.word}
        onClose={()=>{sound.stop();open(null);}}>
        <div className="v33-bar"><b>{detail.meaning}</b>
          <button aria-label="Đóng" onClick={()=>dialog.current.close()}><Icon name="close"/></button></div>
        <Examples w={detail} {...{prefs,change,stars,star}}/>
        {sound.status&&<p role="alert">{sound.status}</p>}
      </dialog>}
    </div>
  </Sound.Provider>;
}
