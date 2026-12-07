// Dev tool page: JSON repair, JWT decoding, key generation:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { errorIndex, lineCol, printJson, repairJson } from '../src/dev-tools/jsonRepair.js';

const fix = (src) => {
  const r = repairJson(src);
  assert.equal(r.error, '');
  return { json: printJson(r.tree, { indent: 0 }), msgs: r.fixes.map((f) => f.msg) };
};

test('valid JSON: unchanged, no fixes, long numbers and duplicate keys kept', () => {
  const src = '{"a":[1,2.5,-3e4,true,null],"b":{"c":"x\\ny"},"big":12345678901234567890,"a":0}';
  const r = fix(src);
  assert.equal(r.json, src);
  assert.deepEqual(r.msgs, []);
});

test('missing closing brackets are added', () => {
  assert.equal(fix('{"a": [1, 2, {"b": 3').json, '{"a":[1,2,{"b":3}]}');
  assert.equal(fix('[{"a":1},{"b":2}').json, '[{"a":1},{"b":2}]');
});

test('a bracket left open in the middle is closed where the next sibling starts', () => {
  assert.equal(fix('{"a": [1, 2, "b": 3}').json, '{"a":[1,2],"b":3}');
  assert.equal(fix('[{"a": 1, {"b": 2}]').json, '[{"a":1},{"b":2}]');
  assert.equal(fix('[{"a": 1]').json, '[{"a":1}]');
});

test('extra and swapped brackets', () => {
  assert.equal(fix('{"a": 1}}').json, '{"a":1}');
  assert.equal(fix('{"a": 1]]').json, '{"a":1}');
  assert.equal(fix('[1, 2}').json, '[1,2]');
});

test('commas: trailing, doubled, missing', () => {
  assert.equal(fix('[1,,2,]').json, '[1,2]');
  assert.equal(fix('{"a":1 "b":2,}').json, '{"a":1,"b":2}');
  assert.equal(fix('[1 2 3]').json, '[1,2,3]');
});

test('JS / Python style: quotes, keys, comments, literals, numbers', () => {
  const r = fix(`// cfg
  {name: 'Kai', ok: True, x: None, /* c */ n: +01, m: .5, h: 0x1F, "s": “hi”, d: 2024-01-01}`);
  assert.equal(r.json, '{"name":"Kai","ok":true,"x":null,"n":1,"m":0.5,"h":31,"s":"hi","d":"2024-01-01"}');
  assert.equal(r.msgs[0], 'Bỏ chú thích //');
});

test('missing closing quote before the next line', () => {
  assert.equal(fix('{\n  "a": "hello,\n  "b": 2\n}').json, '{"a":"hello","b":2}');
  assert.equal(fix('{\n  "a": "hello\n}').json, '{"a":"hello"}');
});

test('text around the JSON, fences, several root values', () => {
  assert.equal(fix('Đây là kết quả:\n```json\n{"a":1}\n```\nXong.').json, '{"a":1}');
  assert.equal(fix('Kết quả: {"a":1} hết').json, '{"a":1}');
  assert.equal(fix('{"a":1}\n{"a":2}').json, '[{"a":1},{"a":2}]');
});

test('stray characters are skipped, missing values become null', () => {
  assert.equal(fix('{"a": @1, "b": }').json, '{"a":1,"b":null}');
});

test('printJson: indent and sorted keys', () => {
  const t = repairJson('{"b":1,"a":{"d":[],"c":{}}}').tree;
  assert.equal(printJson(t, { indent: 2, sortKeys: true }), '{\n  "a": {\n    "c": {},\n    "d": []\n  },\n  "b": 1\n}');
});

test('positions', () => {
  assert.deepEqual(lineCol('ab\ncd', 4), { line: 2, col: 2 });
  assert.equal(errorIndex('ab\ncd', 'Unexpected token (line 2 column 2)'), 4);
  assert.equal(errorIndex('x', 'Unexpected token at position 7'), 7);
});
