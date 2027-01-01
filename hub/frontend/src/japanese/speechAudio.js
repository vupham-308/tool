export function encodeWave(samples) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const data = new DataView(bytes);
  const tag = (offset, word) => [...word].forEach((char, index) => data.setUint8(offset + index, char.charCodeAt(0)));
  tag(0, 'RIFF'); data.setUint32(4, bytes.byteLength - 8, true);
  tag(8, 'WAVE'); tag(12, 'fmt '); data.setUint32(16, 16, true);
  data.setUint16(20, 1, true); data.setUint16(22, 1, true);
  data.setUint32(24, 16_000, true); data.setUint32(28, 32_000, true);
  data.setUint16(32, 2, true); data.setUint16(34, 16, true);
  tag(36, 'data'); data.setUint32(40, samples.length * 2, true);
  samples.forEach((value, i) => {
    const clamped = Math.max(-1, Math.min(1, value));
    data.setInt16(44 + i * 2, clamped * (clamped < 0 ? 32768 : 32767), true);
  });
  return new Blob([bytes], { type: 'audio/wav' });
}

async function decodeRecording(recording) {
  const decoder = new AudioContext();
  try {
    const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
    const length = Math.min(30 * 16_000, Math.max(1, Math.floor(decoded.duration * 16_000)));
    const convert = new OfflineAudioContext(1, length, 16_000);
    const source = convert.createBufferSource();
    source.buffer = decoded;
    source.connect(convert.destination);
    source.start();
    return (await convert.startRendering()).getChannelData(0);
  } finally {
    await decoder.close();
  }
}

export async function recordingToWave(recording) {
  return encodeWave(await decodeRecording(recording));
}

export function analyzeSpeechSamples(samples) {
  const frame=320;
  const levels=[];
  for(let start=0;start+frame<=samples.length;start+=frame){
    let square=0;
    for(let i=start;i<start+frame;i++)square+=samples[i]**2;
    levels.push(Math.sqrt(square/frame));
  }
  const noise=[...levels].sort((a,b)=>a-b)[Math.floor(levels.length*.2)]??0;
  const gate=Math.max(.003,Math.min(.025,noise*3));
  const voice=levels.flatMap((level,index)=>level>=gate?[index]:[]);
  const regions=[];
  for(const index of voice){
    const last=regions.at(-1);
    if(last&&index-last.end<28)last.end=index;
    else regions.push({start:index,end:index});
  }
  const parts=regions.filter(({start,end})=>end-start>=6);
  const breaths=parts.slice(1).map((part,index)=>(part.start-parts[index].end)*.02);
  return {
    audible:voice.length>=8,
    pauses:breaths.filter(seconds=>seconds>=.6).length,
    clips:parts.length>1&&parts.length<=5?parts.map(({start,end})=>encodeWave(
      samples.subarray(Math.max(0,start-6)*frame,Math.min(samples.length,(end+7)*frame)),
    )):[],
  };
}

export async function prepareSpeechRecording(recording) {
  const samples=await decodeRecording(recording);
  const boosted=boostQuietSpeech(samples);
  return {...analyzeSpeechSamples(boosted),wave:encodeWave(boosted)};
}

// Apply gain only when several frames rise above the room noise. Keep headroom for bursts.
export function boostQuietSpeech(samples) {
  const levels=[];
  let peak=0;
  for(let start=0;start+320<=samples.length;start+=320){
    let sum=0;
    for(let i=start;i<start+320;i++){
      peak=Math.max(peak,Math.abs(samples[i]));
      sum+=samples[i]**2;
    }
    levels.push(Math.sqrt(sum/320));
  }
  if(!levels.length||!peak||peak>=.45)return samples;
  levels.sort((a,b)=>a-b);
  const floor=levels[Math.floor(levels.length*.2)];
  const voice=levels[Math.floor(levels.length*.85)];
  if(voice<.001||voice<floor*4||levels.filter(level=>level>=Math.max(.001,floor*4)).length<8)return samples;
  const gain=Math.min(6,.032/voice,.85/peak);
  return gain>1.2?samples.map(value=>value*gain):samples;
}
