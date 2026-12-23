import test from 'node:test';
import assert from 'node:assert/strict';
import { lineTimed, lineTime, withLineTiming } from '../src/japanese/playerTiming.js';

test('recording timestamps display hundredths correctly across minute boundaries', () => {
  assert.equal(lineTime(7.29), '0:07.29');
  assert.equal(lineTime(60.53), '1:00.53');
  assert.equal(lineTime(59.999), '1:00.00');
  assert.equal(lineTime(NaN), '—');
});

test('published Kaiwa timings work without DB rows, and valid admin overrides take precedence', () => {
  const script = [
    { t: 'First', start: 1, end: 3 },
    { t: 'Second', start: 3, end: 5 },
  ];
  assert.deepEqual(withLineTiming(script, {}), script);
  const fixed = withLineTiming(script, { 0: [1.2, 3.1], 1: [5, 4] });
  assert.equal(fixed[0].start, 1.2);
  assert.equal(fixed[1], script[1]);
  assert.equal(script[0].start, 1);
  assert.equal(lineTimed({ start: 3 }), false);
  assert.equal(lineTimed({ start: 0, end: Infinity }), false);
  assert.equal(lineTimed({ start: -1, end: 3 }), false);
  assert.ok(fixed.every(lineTimed));
});
