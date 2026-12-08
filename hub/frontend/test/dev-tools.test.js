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

/* ---------- HTML render ---------- */
import { fill, findVars, highlight, lint, varNames } from '../src/dev-tools/htmlTemplate.js';

test('html: template variables are recognized in text, attributes and tag positions', () => {
  const src = '<p class="{cls}" data-x={id}>Xin chào {userName}, đơn {{ orderId }} giá ${total}</p>';
  assert.deepEqual(varNames(findVars(src)), ['cls', 'id', 'userName', 'orderId', 'total']);
  assert.deepEqual(lint(src), []);
});

test('html: variables never produce structure errors', () => {
  const srcs = [
    '<a href={link}>{label}</a>',
    '<div {attrs}><span>{a}</span></div>',
    '<{tag}>x</{tag}>',
    '<img src="{{ avatar }}" alt={name}>',
    '<ul>{{#each items}}<li>{{name}}</li>{{/each}}</ul>',
    '<p title="a > b {x}">ok</p>',
  ];
  for (const s of srcs) assert.deepEqual(lint(s), [], s);
});

test('html: structure problems are reported with a position', () => {
  const msgs = (s) => lint(s).map((p) => p.msg);
  assert.match(msgs('<div><span>x</div>')[0], /<span> chưa được đóng trước <\/div>/);
  assert.match(msgs('<div>x</div></section>')[0], /<\/section> không có thẻ mở/);
  assert.match(msgs('<div>open')[0], /<div> chưa được đóng/);
  assert.match(msgs('<a href="x>link</a>')[0], /thiếu dấu >/);
  assert.match(msgs('<!-- hi')[0], /Chú thích/);
  assert.equal(lint('<div id="a"></div><p id="a"></p>')[0].level, 'warn');
  assert.deepEqual(lint('<div id="{x}"></div><p id="{x}"></p>'), []);
  // Optional closing tags, void elements and svg self-closing are fine
  assert.deepEqual(lint('<ul><li>a<li>b</ul><br><img src=x><svg><path d="M0 0"/></svg><table><tr><td>1</table>'), []);
  assert.equal(lint('<div>x</div>').length, 0);
  assert.equal(lint('<p>a</p>\n<div/>')[0].level, 'warn');
});

test('html: code in script/style is not taken for variables, {{x}} still is', () => {
  const src = '<style>.a{color:red}</style><script>if (a) {go} const s = `${b}`; var t = "{{token}}";</script><p>{name}</p>';
  assert.deepEqual(varNames(findVars(src)), ['token', 'name']);
  assert.deepEqual(lint(src), []);
});

test('html: fill escapes values for where they land, marks the empty ones', () => {
  const src = '<a title="{t}">{name} {missing}</a><script>var x = {{n}};</script>';
  const vals = { t: '"q" & <b>', name: '<i>An</i>', n: '42' };
  assert.equal(fill(src, vals), '<a title="&quot;q&quot; &amp; &lt;b&gt;">&lt;i&gt;An&lt;/i&gt; {missing}</a><script>var x = 42;</script>');
  assert.match(fill(src, vals, { mark: true }), /<mark class="__tpl-var"[^>]*>\{missing\}<\/mark>/);
  // A variable inside an attribute is never wrapped in <mark> (that would break the tag)
  assert.equal(fill('<a href="{u}">x</a>', {}, { mark: true }), '<a href="{u}">x</a>');
});

test('html: editor coloring escapes everything and tags variables', () => {
  const h = highlight('<b class="x">{user}</b><script>1<2</script>');
  assert.ok(!/<b /.test(h) && h.includes('&lt;b'));
  assert.match(h, /<span class="h-var">\{user\}<\/span>/);
  assert.match(h, /<span class="h-attr">class<\/span>/);
});
