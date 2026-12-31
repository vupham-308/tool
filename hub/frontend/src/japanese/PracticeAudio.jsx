import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { authFetch } from '../shared/auth.js';
import { prepareSpeechRecording } from './speechAudio.js';
import { clipPath } from './practice33.js';
import { synthesizeAlpha } from './alpha.js';

export const Sound = createContext(null);
export function Icon({ name, size = 22 }) {
  const paths = {
    play: 'M4 9h3l5-5v16l-5-5H4z M16 8q4 4 0 8 M19 5q7 7 0 14',
    mic: 'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0z M5 11v1a7 7 0 0 0 14 0v-1 M12 19v3 M9 22h6',
    listen:'M3 15v-3a9 9 0 0 1 18 0v3 M3 14q0-2 2-2h2v9H5q-2 0-2-2z M21 14q0-2-2-2h-2v9h2q2 0 2-2z',
    write:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1z M14 6l4 4 M4 16l4 4',
    review:'M3 11a9 9 0 1 1 1 6 M3 5v6h6 M12 7v6l3 2',
    exam:'M5 3h14v11H5z M2 4h3v7Q2 10 2 4 M22 4h-3v7q3-1 3-7 M7 14q5 5 10 0 M12 17v4 M8 21h8',
    book:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5Q16 3 12 6v14',
    story:'M4 4h16q2 0 2 2v10q0 2-2 2H9l-6 4 1-4q-2 0-2-2V6q0-2 2-2 M7 9h10 M7 13h6',
    match:'M3 4h7v6H3z M14 4h7v6h-7z M3 14h7v6H3z M14 14h7v6h-7z',
    star:'M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z',
    close:'M6 6l12 12M18 6 6 18',check:'M4 13l5 5L20 6',next:'M4 12h16m-6-6 6 6-6 6',
    stop:'M5 5h14v14H5z',settings:'M3 7h5m4 0h9M3 17h10m4 0h4M8 4h4v6H8zM13 14h4v6h-4z',
    triangle:'M8 5l12 7-12 7z',pause:'M9 5v14M15 5v14',
    slow:'M2 15q0-10 8-10t8 10H2 M5 15l-1 4 M15 15l1 4 M17 11q5-5 5 0 0 3-4 3 M7 6l3 5 3-5 M10 11v4',
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill={name==='stop'?'currentColor':'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>;
}
export function useSound(volume, prefs) {
  const audio = useRef(null);
  const chime = useRef(null);
  const timer=useRef(null);
  const notes=useRef(new Set());
  function signal(ok) {
    if (!volume || prefs.chime===false) return;
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      const ctx=chime.current ||= new AudioCtx();
      if(ctx.state==='suspended')ctx.resume().catch(()=>{});
      const now=ctx.currentTime;
      // Short bell strike. Each partial fades separately to avoid a click.
      const partials=ok?[[1160,0.11,0.40],[2916,0.031,0.19],[4610,0.012,0.085]]:[[330,0.14,0.29],[660,0.04,0.24]];
      for(const [hz,level,decay] of partials) {
        const tone=ctx.createOscillator(), gain=ctx.createGain();
        tone.frequency.value=hz;
        if(!ok)tone.frequency.exponentialRampToValueAtTime(hz*0.54,now+0.21);
        gain.gain.setValueAtTime(0,now);
        gain.gain.linearRampToValueAtTime(level*volume/100,now+0.005);
        gain.gain.exponentialRampToValueAtTime(0.00001,now+decay);
        tone.connect(gain).connect(ctx.destination);
        notes.current.add(tone);
        tone.onended=()=>notes.current.delete(tone);
        tone.start(now); tone.stop(now+decay);
      }
    } catch { /* A blocked sound must never block grading. */ }
  }
  const [status,setStatus] = useState('');
  const pending = useRef(null);
  const [playing,setPlaying] = useState('');
  const [finishedPlayback,setFinishedPlayback]=useState(null);
  const [recording,setRecording] = useState(false);
  const [service,setService] = useState('');
  const tiles = useRef([]);
  const stopPlayback = () => {
    pending.current?.abort();
    pending.current=null;
    clearTimeout(timer.current);
    timer.current=null;
    for(const tone of notes.current)tone.stop();
    notes.current.clear();
    const old = audio.current;
    audio.current=null;
    if (old instanceof Audio) old.pause();
    setPlaying('');
    setStatus('');
  };
  const stop = () => {
    tiles.current.length=0;
    stopPlayback();
  };
  useEffect(()=>{
    const abort = new AbortController();
    (async()=>{
      try {
        const options={signal:abort.signal};
        if (import.meta.env.DEV) {
          const response=await fetch('local-speech',options);
          if(response.ok&&(await response.json()).text==='ready')setService('local');
        } else {
          const response=await fetch('api/config',options);
          if(response.ok&&(await response.json()).speech===true)setService('server');
        }
      } catch { /* recording and playback still work */ }
    })();
    return ()=>{
      abort.abort();stop();
      chime.current?.close().catch(()=>{});chime.current=null;
    };
  },[]);
  useEffect(()=>{if (audio.current instanceof Audio) audio.current.volume=volume/100;},[volume]);
  async function read({word:w,ex,text},slow=false,onTileDone) {
    if (recording) return;
    if (onTileDone) stopPlayback();
    else stop();
    if (!volume) {
      if (onTileDone) onTileDone();
      else setStatus('Âm lượng đang ở 0%. Hãy tăng âm lượng để nghe.');
      return;
    }
    const key = w ? w.id+'-'+(ex?.clip||0) : text;
    const rate=slow?0.7:prefs.rate;
    function events(sound) {
      audio.current=sound;
      setPlaying(key);
      sound.volume=volume/100;
      sound.onended=()=>{
        if(audio.current!==sound)return;
        if(w)setFinishedPlayback({key});
        setPlaying('');
        audio.current=null;
        onTileDone?.();
      };
      sound.onerror=()=>{
        if(audio.current!==sound)return;
        stopPlayback();
        setStatus('Không phát được âm thanh.');
        onTileDone?.();
      };
    }
    {
      let url;
      if (w && !w.lesson) url = clipPath(w,ex);
      else {
        const controller = new AbortController();
        pending.current=controller;
        const spoken=w?(ex?.ja||w.reading):text;
        try {
          const {audio} = await synthesizeAlpha([spoken],controller.signal);
          if(controller.signal.aborted)return;
          url=URL.createObjectURL(audio);
          controller.signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
          if(controller.signal.aborted)return;
        } catch {
          if(!controller.signal.aborted){
            pending.current=null;
            setStatus('Chưa tải được giọng Alpha.');
            onTileDone?.();
          }
          return;
        }
      }
      const sound=new Audio(url);
      sound.playbackRate=rate; events(sound);
      sound.play().catch(()=>sound.onerror());
    }
  }
  const play=(word,ex,slow)=>read({word,ex},slow);
  function playNextTile() {
    const tile=tiles.current[0];
    if (!tile) return;
    read({text:tile.text},false,()=>{
      if (tiles.current[0]!==tile) return;
      tiles.current.shift();
      if (tile.result!==undefined) signal(tile.result);
      if(tile.pause&&tiles.current.length)timer.current=setTimeout(playNextTile,tile.pause);
      else playNextTile();
    });
  }
  function playTile(text,result,pause) {
    if (recording || !volume) return;
    tiles.current.push({text,result,pause});
    if (tiles.current.length===1) playNextTile();
  }
  function feedback(ok,answer,{alwaysRead=false}={}) {
    stop();
    signal(ok);
    if(answer&&volume&&(alwaysRead||(ok&&prefs.auto!==false))) {
      timer.current=setTimeout(()=>read(answer),prefs.chime===false?0:420);
    }
  }
  return {stop,play,playTile,feedback,status,playing,finishedPlayback,recording,setRecording,service,auto:prefs.auto!==false};
}
export function Listen({ w, ex, slow=false, label, big=false }) {
  const sound=useContext(Sound);
  const active=sound.playing===w.id+'-'+(ex?.clip||0);
  return <button className={'v33-sound'+(big?' big':'')+(active?' active':'')} type="button" disabled={sound.recording}
    aria-label={label || ('Nghe '+(ex?.ja||w.reading))} onClick={()=>sound.play(w,ex,slow)}>
    <Icon name={slow?'slow':'play'} size={big?28:19}/>{label}</button>;
}

function recordingTime(seconds) {
  const total=Math.floor(seconds||0);
  return Math.floor(total/60)+':'+String(total%60).padStart(2,'0');
}

function RecordingPlayer({url}) {
  const sound=useContext(Sound);
  const player=useRef(null);
  const [time,setTime]=useState(0);
  const [duration,setDuration]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{if(sound.playing)player.current?.pause();},[sound.playing]);
  function toggle(){
    const audio=player.current;
    if(!audio.paused){audio.pause();return;}
    audio.play().catch(()=>setFailed(true));
  }
  function updateDuration({currentTarget}){
    if(Number.isFinite(currentTarget.duration))setDuration(currentTarget.duration);
  }
  function seek(event){
    const position=event.target.valueAsNumber;
    player.current.currentTime=position;
    setTime(position);
  }
  return <div className="v33-recording-player">
    <audio ref={player} src={url} preload="metadata"
      onLoadedMetadata={updateDuration} onDurationChange={updateDuration}
      onTimeUpdate={event=>setTime(event.currentTarget.currentTime)}
      onPlay={()=>{setFailed(false);setPlaying(true);sound.stop();}}
      onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)} onError={()=>setFailed(true)}/>
    <button type="button" className="v33-replay-button" onClick={toggle}
      aria-label={playing?'Tạm dừng bản thu':'Nghe lại bản thu'}>
      <Icon name={playing?'pause':'triangle'} size={19}/>
    </button>
    <div className="v33-replay-track">
      <div className="v33-bar"><b>Bản thu của bạn</b><small>{recordingTime(time)} / {recordingTime(duration)}</small></div>
      <input aria-label="Vị trí phát bản thu" aria-valuetext={recordingTime(time)} type="range"
        min={0} max={duration||1} step={0.01} value={Math.min(time,duration)} disabled={!duration}
        style={{'--recording-progress':(duration?Math.min(100,100*time/duration):0)+'%'}} onChange={seek}/>
    </div>
    {failed&&<small role="alert">Chưa phát được bản thu.</small>}
  </div>;
}

export function Recorder({ onText, assess, onSelf, disabled, shortPhrase=false, label='Bấm để nói' }) {
  const sound=useContext(Sound);
  const [phase,setPhase]=useState('idle');
  const [error,setError]=useState('');
  const [url,setUrl]=useState('');
  const job=useRef(null);
  const service=useRef(sound.service);
  service.current=sound.service;
  const waveform=useRef(null);
  function release(x) {
    clearTimeout(x.timer);
    cancelAnimationFrame(x.frame);
    x.audioContext?.close().catch(()=>{});
    x.audioContext=null;
    x.stream?.getTracks().forEach(track=>track.stop());
  }
  useEffect(()=>()=>{ if (url) URL.revokeObjectURL(url); },[url]);
  useEffect(()=>()=> {
    const x=job.current;
    job.current=null;
    if(x){release(x);x.abort.abort();sound.setRecording(false);}
  },[]);
  function finish(x){
    release(x);
    if(job.current!==x)return;
    job.current=null;
    sound.setRecording(false);
    setPhase('idle');
  }
  async function recognize(blob,x,service){
    setPhase('waiting');
    let playable=false;
    try {
      const audio=await prepareSpeechRecording(blob);
      if(job.current!==x)return;
      setUrl(URL.createObjectURL(audio.wave));
      playable=true;
      if(!audio.audible)throw Error('Tín hiệu quá nhỏ. Hãy nói gần mic hơn rồi thử lại.');
      async function transcribe(body,form='kana') {
        const options={method:'POST',body,headers:{'Content-Type':'audio/wav'},signal:x.abort.signal};
        const response=service==='local'?await fetch('local-speech',options):await authFetch('api/transcribe?form='+form,options);
        if(response.status===401)throw Error('Hãy đăng nhập lại để chấm bản thu.');
        if(response.status===429)throw Error('Bộ nhận diện đang bận. Thử lại sau vài giây.');
        if(!response.ok)throw Error('Chưa nhận dạng được bản thu. Hãy thử lại.');
        return (await response.json()).text?.trim()||'';
      }
      let text=await transcribe(audio.wave);
      if(service==='server'&&shortPhrase&&assess&&!assess(text).ok&&!x.abort.signal.aborted){
        const alternative=await transcribe(audio.wave,'hiragana').catch(()=> '');
        if(alternative&&(assess(alternative).ok||assess(alternative).score>assess(text).score))text=alternative;
      }
      if(audio.clips.length&&assess&&!assess(text).ok){
        const chunks=[];
        for(const clip of audio.clips){
          if(x.abort.signal.aborted)return;
          chunks.push(await transcribe(clip).catch(()=> ''));
        }
        const joined=chunks.join(' ').trim();
        if(joined&&(assess(joined).ok||assess(joined).score>assess(text).score))text=joined;
      }
      if(!text)throw Error('Chưa nghe rõ. Hãy thử lại gần mic hơn.');
      if(job.current===x){
        onText(text,{pauses:audio.pauses});
      }
    }catch(e){if(job.current===x){
      if(!playable)setUrl(URL.createObjectURL(blob));
      setError(e.message);
    }}
    finally{finish(x);}
  }
  async function start(){
    if(job.current)return;
    sound.stop();
    setError('');setUrl('');
    const x={abort:new AbortController(),chunks:[]};
    job.current=x;
    sound.setRecording(true);
    setPhase('opening');
    try {
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('unsupported');
      x.stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});
      if(job.current!==x){release(x);return;}
      const recorder=x.recorder=new MediaRecorder(x.stream);
      recorder.ondataavailable=ev=>{if(ev.data.size)x.chunks.push(ev.data);};
      recorder.onerror=()=>{if(job.current===x){setError('Thu âm bị gián đoạn. Thử lại nhé.');finish(x);}};
      recorder.onstop=()=>{
        release(x);
        if(job.current!==x)return;
        const blob=new Blob(x.chunks,{type:recorder.mimeType});
        if(!blob.size){
          setError('Chưa thu được âm thanh.');
          finish(x);
          return;
        }
        if(service.current){
          recognize(blob,x,service.current);
        }else{
          setUrl(URL.createObjectURL(blob));
          setError('Chưa kết nối được bộ nhận diện. Bạn có thể nghe lại hoặc gõ câu.');
          finish(x);
        }
      };
      recorder.start();
      setPhase('recording');
      x.timer=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},30000);
      try {
        const context=x.audioContext=new AudioContext();
        const analyzer=context.createAnalyser();
        analyzer.fftSize=512;
        context.createMediaStreamSource(x.stream).connect(analyzer);
        const samples=new Uint8Array(analyzer.fftSize);
        function draw(){
          if(job.current!==x||recorder.state!=='recording')return;
          const canvas=waveform.current, pen=canvas?.getContext('2d');
          if(pen){
            analyzer.getByteTimeDomainData(samples);
            pen.clearRect(0,0,canvas.width,canvas.height);
            pen.beginPath();
            pen.strokeStyle=getComputedStyle(canvas).color;
            samples.forEach((value,index)=>{
              const px=index*canvas.width/(samples.length-1), py=value*canvas.height/256;
              if(index===0)pen.moveTo(px,py);
              else pen.lineTo(px,py);
            });
            pen.stroke();
          }
          x.frame=requestAnimationFrame(draw);
        }
        x.frame=requestAnimationFrame(draw);
      } catch { /* A recording can still be submitted without a waveform. */ }
    } catch(e) {
      if(job.current===x)setError(e.message==='unsupported'?'Mic cần HTTPS hoặc localhost và trình duyệt hỗ trợ ghi âm.':'Không mở được mic. Hãy kiểm tra quyền micro rồi thử lại.');
      finish(x);
    }
  }
  return <div className="v33-rec">
    {!disabled&&<button type="button" className={'v33-mic '+phase} disabled={['opening','waiting'].includes(phase)}
      title={phase==='idle'&&sound.service==='server'?'Bản thu tự gửi tới máy chủ Tiếng Nhật khi dừng mic':undefined}
      onClick={()=>phase==='recording'?job.current.recorder.stop():start()}>
      <Icon name={phase==='recording'?'stop':'mic'}/>
      {{idle:url?'Thu lại':label,opening:'Đang mở mic…',waiting:'Đang nhận dạng…',recording:'Dừng thu'}[phase]}
    </button>}
    {phase==='recording'&&<canvas className="v33-waveform" ref={waveform} width={240} height={36} aria-hidden="true"/>}
    {url&&<RecordingPlayer key={url} url={url}/>}
    {error&&<p role="alert">{error}</p>}
    {onSelf&&url&&!disabled&&phase==='idle'&&(error||!sound.service)&&<button type="button" onClick={onSelf}>Xem mẫu để tự đối chiếu</button>}
  </div>;
}
