import assert from 'node:assert/strict';
import test from 'node:test';
import { encodeWave } from '../src/japanese/speechAudio.js';

test('dictation sends signed mono 16 kHz PCM with a valid WAV header', async () => {
  const wave = encodeWave(Float32Array.of(-1, 0, 1));
  const bytes = new DataView(await wave.arrayBuffer());
  assert.equal(wave.type, 'audio/wav');
  assert.equal(bytes.getUint16(22, true), 1);
  assert.equal(bytes.getUint32(24, true), 16000);
  assert.equal(bytes.getUint16(34, true), 16);
  assert.equal(bytes.getUint32(40, true), 6);
  assert.deepEqual([44, 46, 48].map((i) => bytes.getInt16(i, true)), [-32768, 0, 32767]);
});
