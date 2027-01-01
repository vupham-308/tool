import { normalize, rubySlice, matches, words } from './practice33.js';

export const levels = {70:'Người mới',85:'Tiêu chuẩn',95:'Nghiêm ngặt'};
export const defaultSpeechLevel=70;
const kana = ruby => normalize(ruby.replace(/[一-龯々]+\{(.+?)\}/g,'$1'));
const mora = text => text.match(/.[ゃゅょぁぃぅぇぉゎ]?/gu) || [];
const particles = {は:'わ',へ:'え',を:'お'};
const asrText = text => text.normalize('NFKC')
  .replace(/(?<!\d)(?:100|百)とおばん/gu,'ひゃくとおばん')
  .replace(/(?<!\d)(110|119)ばん/gu, (_, number) => number==='110'?'ひゃくとおばん':'ひゃくじゅうきゅうばん');

function model(e) {
  const start=e.ja.indexOf(e.target);
  const units=[];
  let offset=0;
  for(const part of e.parts) {
    const end=offset+part.length;
    for(const [,kanji,reading,char] of rubySlice(e.ruby,offset,part.length).matchAll(/([一-龯々]+)\{([^}]+)\}|(.)/gu)){
      const focus=offset>=start && offset<start+e.target.length;
      const alt=char==='を'||(!focus&&offset===end-1&&part.length>1)?particles[char]:undefined;
      for(const text of normalize(reading||char)){
        if(/[ゃゅょぁぃぅぇぉゎ]/u.test(text)&&units.length) units.at(-1).text+=text;
        else units.push({text,focus,alt,part});
      }
      offset+=(kanji||char).length;
    }
  }
  // Normalize long vowels in context (ボール → ぼうる).
  const sounds=mora(normalize(e.kana));
  return units.map((unit,i)=>({...unit,text:sounds[i]}));
}

const closeSounds=['かが','きぎ','くぐ','けげ','こご','さざ','しじ','すず','せぜ','そぞ',
  'ただ','ちぢ','つづ','てで','とど','はばぱ','ひびぴ','ふぶぷ','へべぺ','ほぼぽ'];
function substitution(unit,heard,threshold){
  if(unit.text===heard||unit.alt===heard)return 0;
  const nearby=closeSounds.some(group=>unit.text.length===1&&heard.length===1&&group.includes(unit.text)&&group.includes(heard));
  const similar=['し ち','しょ そ','つ す','ら な'].some(pair=>pair.split(' ').includes(unit.text)&&pair.split(' ').includes(heard));
  return nearby?(threshold===70?.35:threshold===85?.55:.8):similar?(threshold===70?.55:threshold===85?.72:.9):1;
}

// Minimum edit path keeps an omitted sound from shifting the rest of the sentence.
function align(units,heard,threshold) {
  const rows=Array.from({length:units.length+1},(_,i)=>Array.from({length:heard.length+1},(_,j)=>i+j));
  const change=(i,j)=>substitution(units[i-1],heard[j-1],threshold);
  for(let i=1;i<rows.length;i++)for(let j=1;j<=heard.length;j++){
    rows[i][j]=Math.min(rows[i-1][j]+1,rows[i][j-1]+1,rows[i-1][j-1]+change(i,j));
  }
  const pairs=[];
  let i=units.length,j=heard.length;
  while(i||j){
    const cost=rows[i][j];
    if(i&&j&&Math.abs(cost-rows[i-1][j-1]-change(i,j))<1e-8){
      const penalty=change(i,j);
      pairs.push({...units[i-1],heard:heard[j-1],diff:penalty>0,penalty});
      i--;j--;
    }else if(i&&Math.abs(cost-rows[i-1][j]-1)<1e-8){
      pairs.push({...units[--i],heard:'',diff:true,penalty:1});
    }else{
      pairs.push({...(units[i]||units[i-1]),text:'',heard:heard[--j],diff:true,penalty:1});
    }
  }
  return pairs.reverse();
}

export function speechPhrases(e){
  let offset=0;
  return e.parts.map(part=>{
    const ruby=rubySlice(e.ruby,offset,part.length);
    offset+=part.length;
    return {ja:part,ruby,kana:ruby.replace(/[一-龯々]+\{(.+?)\}/g,'$1'),target:part,parts:[part]};
  }).filter(phrase=>normalize(phrase.kana));
}

function repairSpeech(value,units,e){
  const parts=speechPhrases(e).map(phrase=>normalize(phrase.kana));
  const expected=units.map(unit=>unit.text).join('');
  let cleaned=value;
  for(const filler of ['えーと','ええと','あのー','あのう','えっと']){
    if(!expected.includes(filler))cleaned=cleaned.replaceAll(filler,'');
  }
  if(expected&&cleaned!==expected&&cleaned.endsWith(expected)){
    const attempt=mora(cleaned.slice(0,-expected.length));
    const model=mora(expected);
    const matching=attempt.filter((sound,index)=>sound===model[index]).length;
    if(attempt.length<=model.length&&matching>=Math.ceil(attempt.length*.6))return expected;
  }
  // Remove restarts only when the following pronunciation matches the intended phrase.
  for(const phrase of [expected,...parts]){
    if(!phrase)continue;
    const sounds=mora(phrase);
    for(let length=sounds.length;length>0;length--){
      const prefix=sounds.slice(0,length).join('');
      if(expected.includes(prefix+phrase))continue;
      const duplicate=prefix+phrase;
      while(cleaned.includes(duplicate))cleaned=cleaned.replace(duplicate,phrase);
    }
  }
  return cleaned;
}

const lessonTargets=new WeakMap();
function targetsFor(list){
  if(!lessonTargets.has(list)){
    lessonTargets.set(list,new Set(list.flatMap(w=>w.examples.map(e=>kana(rubySlice(e.ruby,e.ja.indexOf(e.target),e.target.length))))));
  }
  return lessonTargets.get(list);
}
const vowels=['あかがさざただなはばぱまやらわゃ','いきぎしじちぢにひびぴみり','うくぐすずつづぬふぶぷむゆるゅ','えけげせぜてでねへべぺめれ','おこごそぞとどのほぼぽもよろょ'];
function longVowel(prev,sound){
  const index=vowels.findIndex(group=>prev&&group.includes(prev.at(-1)));
  return sound==='ー'||(index>=0&&['あ','い','う','えい','おう'][index].includes(sound)&&!!sound);
}

export function assessHeadword(text,word,threshold=defaultSpeechLevel,vocabulary=words){
  const alternatives=value=>value.split(/[、,，/／]/u).map(part=>normalize(part.replace(/[~～－]/gu,''))).filter(Boolean);
  const heard=normalize(asrText(text));
  const kanaReadings=alternatives(word.reading);
  const written=/[^~～－][~～－][^~～－]/u.test(word.word)?[]:alternatives(word.word);
  const results=kanaReadings.map(reading=>{
    const transcript=written.includes(heard)?reading:heard;
    return assessSpeech(transcript,{ja:reading,kana:reading,ruby:reading,target:reading,parts:[reading]},
      threshold,vocabulary);
  });
  return results.sort((a,b)=>Number(b.ok)-Number(a.ok)||b.score-a.score)[0];
}

export function assessSpeech(text,e,threshold=defaultSpeechLevel,vocabulary=words){
  text=asrText(text);
  const units=model(e);
  let value=normalize(text);
  const readings=[...e.ruby.matchAll(/([一-龯々]+)\{(.+?)\}/g)];
  for(const [,word,reading] of readings.sort((a,b)=>b[1].length-a[1].length))value=value.replaceAll(word,normalize(reading));
  const cleaned=repairSpeech(value,units,e);
  const pairs=align(units,matches(text,e)?units.map(u=>u.text):mora(cleaned.replace(/ですぅ$/,'です')),threshold);
  const focus=pairs.filter(p=>p.focus),rest=pairs.filter(p=>!p.focus);
  const ratio=group=>1-group.reduce((sum,p)=>sum+p.penalty,0)/Math.max(1,group.length);
  const score=Math.round(100*(rest.length?0.6*ratio(focus)+0.4*ratio(rest):ratio(focus)));
  const spoken=focus.map(p=>p.heard).join('');
  const expectedFocus=focus.map(p=>p.text).join('');
  const emergencyNumbers=['ひゃくとおばん','ひゃくじゅうきゅうばん'];
  const anotherNumber=emergencyNumbers.includes(expectedFocus) && !cleaned.includes(expectedFocus) &&
    emergencyNumbers.some(number=>number!==expectedFocus && cleaned.includes(number));
  const other=anotherNumber || spoken!==expectedFocus&&targetsFor(vocabulary).has(spoken);
  const lengthChange=pairs.some((p,i)=>p.diff&&([p.text,p.heard].some(s=>s==='っ'||s==='ー')||
    (!p.text||!p.heard)&&longVowel(pairs[i-1]?.text,p.text||p.heard)));
  const caution=other?'Máy nghe thành một từ khác trong bài.':lengthChange?'Kiểm tra lại trường âm hoặc âm ngắt っ.':'';
  const coverage=group=>group.filter(p=>p.text&&p.heard).length/Math.max(1,group.filter(p=>p.text).length);
  const phrases=speechPhrases(e).map((phrase,index,all)=>{
    const start=all.slice(0,index).reduce((sum,p)=>sum+mora(normalize(p.kana)).length,0);
    const end=start+mora(normalize(phrase.kana)).length;
    let position=0;
    const relevant=pairs.filter(p=>{
      const inPhrase=position>=start&&position<end;
      if(p.text)position++;
      return inPhrase;
    });
    const heard=relevant.map(p=>p.heard).join('');
    const tone=!heard?'missing':coverage(relevant)<.7?'missing':ratio(relevant)>=.9?'good':'near';
    return {...phrase,heard,tone};
  });
  const complete=coverage(pairs)>=.85&&coverage(focus)>=.8&&phrases.every(p=>p.tone!=='missing');
  const ok=score>=threshold&&!caution&&complete&&ratio(focus)>=.55;
  const label=ok?(score>=95?'Xuất sắc!':'Tốt lắm!'):score>=70?'Gần đúng rồi!':score>=50?'Thử lại nhé':'Máy chưa nghe rõ';
  return {pairs,phrases,complete,repaired:cleaned!==value,ok,score,caution,label,threshold};
}
