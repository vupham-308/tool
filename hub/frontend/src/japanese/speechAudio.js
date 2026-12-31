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

export async function recordingToWave(recording) {
  const decoder = new AudioContext();
  try {
    const decoded = await decoder.decodeAudioData(await recording.arrayBuffer());
    const length = Math.min(30 * 16_000, Math.max(1, Math.floor(decoded.duration * 16_000)));
    const convert = new OfflineAudioContext(1, length, 16_000);
    const source = convert.createBufferSource();
    source.buffer = decoded;
    source.connect(convert.destination);
    source.start();
    return encodeWave((await convert.startRendering()).getChannelData(0));
  } finally {
    await decoder.close();
  }
}
