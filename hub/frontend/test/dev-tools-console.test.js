import { test } from 'node:test';
import assert from 'node:assert/strict';
import { access, fileName, fromFileName, parseText, toText, upgradeLegacyItems } from '../src/dev-tools/consoleStore.js';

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


test('My console: migration preserves exact bytes and deletes old file only after permanent upload', async (t) => {
  const { Cloud } = await import('../src/file-transfer/cloud.js');
  const text = '// @hdn-console 1\r\n// @name Test\r\nconsole.log(1);\r\n';
  const actions = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (opts?.method === 'DELETE') {
      actions.push('delete');
      assert.equal(url, '/file-transfer/api/files/old');
      return new Response(null, { status: 204 });
    }
    actions.push('read');
    return new Response(text);
  });
  t.mock.method(Cloud.prototype, 'upload', async (file, opts) => {
    actions.push('upload');
    assert.equal(await file.text(), text);
    assert.equal(file.name, 'hdn-console__code__Test.txt');
    assert.deepEqual(opts, { kind: 'KEEP', sourceFeature: 'MY_CONSOLE' });
    return { id: 'new', expiresAt: null };
  });
  assert.equal(await upgradeLegacyItems([{ id: 'old', token: 'token', name: 'Test', kind: 'code', expiresAt: '2026-12-30' }]), true);
  assert.deepEqual(actions, ['read', 'upload', 'delete']);
  actions.length = 0;
  assert.equal(await upgradeLegacyItems([{ id: 'new', expiresAt: null }]), false);
  assert.deepEqual(actions, []);
});

test('My console: failed migration preserves original file and can be retried', async (t) => {
  const { Cloud } = await import('../src/file-transfer/cloud.js');
  const original = [{ id: 'old', token: 'token', name: 'Test', kind: 'code', expiresAt: '2026-12-30' }];
  const deleted = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    if (opts?.method === 'DELETE') deleted.push(url);
    return new Response('console.log(1)');
  });
  const upload = t.mock.method(Cloud.prototype, 'upload', async () => { throw new Error('quota'); });
  await assert.rejects(upgradeLegacyItems(original), /quota/);
  assert.deepEqual(deleted, []);
  upload.mock.mockImplementation(async () => ({ expiresAt: '2026-12-30' }));
  await assert.rejects(upgradeLegacyItems(original), /chưa hỗ trợ/);
  assert.deepEqual(deleted, []);
});
