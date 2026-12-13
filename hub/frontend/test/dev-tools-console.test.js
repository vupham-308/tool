import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, fileName, fromFileName, parseText, toText } from '../src/dev-tools/consoleStore.js';

test('My console: who may save (verified accounts only)', () => {
  assert.equal(access(null), 'out');
  assert.equal(access({ user: { role: 'USER' } }), 'basic');
  assert.equal(access({ user: { role: 'VERIFIED_USER' } }), 'verified');
  assert.equal(access({ user: { role: 'ADMIN' } }), 'verified');
});

test('My console: file names carry kind and name, other files are ignored', () => {
  const n = fileName({ kind: 'poll', name: '  Đặt hàng / hasaki\\ mở bán__2 ' });
  assert.equal(n, 'hdn-console__poll__Đặt hàng hasaki mở bán_2.txt');
  assert.deepEqual(fromFileName(n), { kind: 'poll', name: 'Đặt hàng hasaki mở bán_2' });
  assert.equal(fileName({ kind: 'weird', name: '' }), 'hdn-console__code__khong-ten.txt');
  assert.equal(fromFileName('report.pdf'), null);
  assert.equal(fromFileName('hdn-console__other__x.txt'), null);
  assert.ok(fileName({ name: 'x'.repeat(500) }).length < 255);
});

test('My console: .txt content round trip, poll config kept even with */ inside', () => {
  const item = {
    name: 'Giá\nhasaki', kind: 'poll', match: 'https://hasaki.vn/*', desc: '', code: "console.log('hi');\n// @name not a header\n\n",
    poll: { config: { name: 'gia', note: 'a */ b' }, reqText: "curl 'https://x' -H 'a: */'", webhookUrl: '' },
  };
  const text = toText(item, new Date('2026-12-13T04:10:00Z'));
  assert.match(text, /^\/\/ @hdn-console 1\n\/\/ @name Giá hasaki\n\/\/ @kind poll\n\/\/ @match https:\/\/hasaki\.vn\/\*\n\/\/ @saved 2026-12-13T04:10:00\.000Z\n/);
  assert.doesNotMatch(text.slice(text.indexOf('/* @hdn-poll') + 3, -4), /\*\//, 'no early end of the comment');
  const back = parseText(text);
  assert.equal(back.name, 'Giá hasaki');
  assert.equal(back.kind, 'poll');
  assert.equal(back.code, "console.log('hi');\n// @name not a header");
  assert.deepEqual(back.poll, item.poll);
  // a plain .txt (written by hand) is all code
  assert.deepEqual(parseText('alert(1)\n'), { name: '', kind: 'code', match: '', desc: '', saved: '', code: 'alert(1)', poll: null });
  // the saved script still runs as is: the header and the closing comment are comments
  assert.doesNotThrow(() => new Function(toText({ name: 'a', code: 'let x = 1;', poll: { config: {} } })));
});
