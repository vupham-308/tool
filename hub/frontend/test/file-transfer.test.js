// Protocol tests without a browser:  npm test   (Node 22+)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkLinkAuth, createKeyPair, deriveSession, linkAuthTag, newLinkSecret, sha256,
} from '../src/file-transfer/transfer/crypto.js';
import { parseHash } from '../src/file-transfer/transfer/session.js';
import { SecureLink } from '../src/file-transfer/transfer/link.js';
import { MAX_TEXT, TransferManager } from '../src/file-transfer/transfer/transfers.js';
import { buildZip, CRC_INIT, crc32Final, crc32Update, uniqueNames } from '../src/file-transfer/transfer/zip.js';
import { zipRemoteFiles } from '../src/file-transfer/zipFiles.js';

const LIMITS = { maxTransfer: 16 * 1024 * 1024, maxFiles: 10, maxSend: 16 * 1024 * 1024, maxReceive: 16 * 1024 * 1024 };

/** Two transport ends wired together, delivering packets asynchronously like a real network. tamper: alter packet n. */
function pipe(id, { tamperAt = -1 } = {}) {
  let count = 0;
  const make = () => ({ id, name: id === 1 ? 'p2p' : 'relay', bufferedAmount: 0, open: true, isOpen() { return this.open; } });
  const a = make();
  const b = make();
  a.send = (buf) => {
    const copy = new Uint8Array(buf);
    if (count++ === tamperAt) copy[copy.length - 1] ^= 1;
    setTimeout(() => b.deliver?.(copy), 0);
  };
  b.send = (buf) => setTimeout(() => a.deliver?.(new Uint8Array(buf)), 0);
  return [a, b];
}

async function handshake() {
  const host = await createKeyPair();
  const guest = await createKeyPair();
  const h = await deriveSession(host.kp.privateKey, host.pub, guest.pub, guest.pub);
  const g = await deriveSession(guest.kp.privateKey, host.pub, guest.pub, host.pub);
  return { h, g };
}

async function setup(opts) {
  const { h, g } = await handshake();
  const [chA, chB] = pipe(2, opts);
  const la = new SecureLink(h.key, true);
  const lb = new SecureLink(g.key, false);
  chA.deliver = (d) => la.receive(chA, d);
  chB.deliver = (d) => lb.receive(chB, d);
  const itemsA = [];
  const itemsB = [];
  const A = new TransferManager({ link: la, pickChannel: () => chA, limits: LIMITS, items: itemsA, onChange() {} });
  const B = new TransferManager({ link: lb, pickChannel: () => chB, limits: LIMITS, items: itemsB, onChange() {} });
  A.setReady();
  B.setReady();
  return { A, B, itemsA, itemsB, chA, chB };
}

const until = async (fn, ms = 5000) => {
  const t0 = Date.now();
  while (!fn()) {
    if (Date.now() - t0 > ms) throw new Error('timeout');
    await new Promise((r) => setTimeout(r, 5));
  }
};

const randomFile = (name, size) => {
  const bytes = new Uint8Array(size);
  for (let i = 0; i < size; i += 65536) globalThis.crypto.getRandomValues(bytes.subarray(i, Math.min(size, i + 65536)));
  return new File([bytes], name, { type: 'application/octet-stream' });
};

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());

test('hai may suy ra cung khoa va cung ma xac minh', async () => {
  const { h, g } = await handshake();
  assert.match(h.sas, /^\d{4}$/);
  assert.equal(h.sas, g.sas);
  // Man in the middle (different key) -> different code (almost certainly)
  const mitm = await createKeyPair();
  const host = await createKeyPair();
  const x = await deriveSession(host.kp.privateKey, host.pub, mitm.pub, mitm.pub);
  const y = await deriveSession(mitm.kp.privateKey, host.pub, mitm.pub, host.pub);
  assert.equal(x.sas, y.sas, 'cung cap khoa thi cung ma');
  assert.equal((await sha256(new Uint8Array([1]))).length, 32);
});

test('link / QR: chu ky HMAC chi dung khi biet khoa va dung cap khoa cong khai', async () => {
  const secret = newLinkSecret();
  const host = await createKeyPair();
  const guest = await createKeyPair();
  const tag = await linkAuthTag(secret, 'host', host.pub, guest.pub);
  assert.equal(await checkLinkAuth(secret, 'host', host.pub, guest.pub, tag), true);
  // Wrong key (the server does not know the part after #)
  assert.equal(await checkLinkAuth(newLinkSecret(), 'host', host.pub, guest.pub, tag), false);
  // Man in the middle swaps the public key
  const mitm = await createKeyPair();
  assert.equal(await checkLinkAuth(secret, 'host', host.pub, mitm.pub, tag), false);
  // Cannot reuse the host's signature to pose as the guest
  assert.equal(await checkLinkAuth(secret, 'guest', host.pub, guest.pub, tag), false);
});

test('doc link #t=token.khoa va #ma', () => {
  const t = 'A'.repeat(22);
  const k = 'b_-'.repeat(7) + 'c';
  assert.deepEqual(parseHash(`#t=${t}.${k}`), { token: t, secret: k });
  assert.deepEqual(parseHash('#123456'), { code: '123456' });
  assert.equal(parseHash('#t=short.x'), null);
  assert.equal(parseHash('#12345'), null);
  assert.equal(parseHash(''), null);
});

test('gui nhieu file (ca file rong, file nhieu goi), noi dung khop tung byte', async () => {
  const { A, itemsA, itemsB } = await setup();
  const files = [randomFile('a.bin', 300_000), randomFile('rỗng.txt', 0), randomFile('ảnh.jpg', 65536), randomFile('c', 7)];
  A.send(files);
  await until(() => itemsA[0]?.status === 'done');
  const got = itemsB[0];
  assert.equal(got.status, 'done');
  assert.equal(got.files.length, 4);
  for (let i = 0; i < files.length; i++) {
    assert.equal(got.files[i].name, files[i].name);
    assert.deepEqual(await bytesOf(got.files[i].blob), await bytesOf(files[i]));
    const crc = crc32Final(crc32Update(CRC_INIT, await bytesOf(files[i])));
    assert.equal(got.files[i].crc, crc);
  }
  assert.equal(itemsA[0].done, itemsA[0].total);
});

test('hai chieu cung luc va xep hang nhieu luot', async () => {
  const { A, B, itemsA, itemsB } = await setup();
  A.send([randomFile('1', 200_000)]);
  A.send([randomFile('2', 10)]);
  B.send([randomFile('3', 150_000)]);
  await until(() => itemsA.filter((x) => x.status === 'done').length === 3 && itemsB.filter((x) => x.status === 'done').length === 3);
  assert.deepEqual(itemsB.filter((x) => x.dir === 'in').map((x) => x.files[0].name).sort(), ['1', '2']);
  assert.deepEqual(itemsA.filter((x) => x.dir === 'in').map((x) => x.files[0].name), ['3']);
});

test('chan vuot gioi han o ca may gui va may nhan', async () => {
  const { A, B, itemsA } = await setup();
  assert.throws(() => A.send([randomFile('big', LIMITS.maxTransfer + 1)]), /vượt giới hạn/);
  // Sender "lies" about the limit: the receiver still rejects
  A.limits = { maxTransfer: 64 * 1024 * 1024, maxFiles: 10, maxSend: 64 * 1024 * 1024 };
  A.send([randomFile('big', LIMITS.maxTransfer + 1)]);
  await until(() => itemsA[0]?.status === 'rejected');
  assert.match(itemsA[0].error, /dung lượng/);
  assert.equal(B.items.length, 0);
});

test('goi tin bi sua tren duong truyen thi that bai, khong nhan file hong', async () => {
  const { A, itemsA, itemsB } = await setup({ tamperAt: 3 });
  A.send([randomFile('x', 400_000)]);
  await until(() => itemsB[0]?.status === 'failed' && itemsA[0]?.status === 'canceled');
  assert.match(itemsB[0].error, /bị hỏng|bị sửa/);
  assert.equal(itemsB[0].files[0].blob, null);
});

test('huy giua chung tu may nhan', async () => {
  const { A, B, itemsA, itemsB } = await setup();
  // Larger than the 4 MB window: the sender must wait for acks, so it is surely still sending when cancelled
  A.send([randomFile('big', 9_000_000)]);
  await until(() => itemsB[0]?.status === 'receiving' && itemsB[0].done > 0);
  B.cancel(itemsB[0]);
  await until(() => itemsA[0].status === 'canceled');
  assert.equal(itemsB[0].status, 'canceled');
  assert.match(itemsA[0].error, /Máy nhận đã huỷ/);
});

test('mat duong truyen thi luot dang chay bao loi', async () => {
  const { A, itemsA, chA } = await setup();
  // Keep the batch in 'sending': a full send buffer makes the sender wait (a fast machine would otherwise finish
  // the whole file between two checks of until() and never be seen 'sending')
  chA.bufferedAmount = Infinity;
  A.send([randomFile('big', 900_000)]);
  await until(() => itemsA[0].status === 'sending');
  chA.open = false;
  A.channelLost(chA, 'Mất kết nối');
  await until(() => itemsA[0].status === 'failed');
});

test('gui text qua kenh ma hoa; text rong / qua dai bi tu choi', async () => {
  const { A, itemsA, itemsB } = await setup();
  A.sendText('Xin chào' + String.fromCharCode(10) + 'https://kaidz.xyz');
  await until(() => itemsB[0]?.kind === 'text');
  assert.equal(itemsB[0].text, 'Xin chào' + String.fromCharCode(10) + 'https://kaidz.xyz');
  assert.equal(itemsB[0].dir, 'in');
  assert.equal(itemsA[0].kind, 'text');
  assert.throws(() => A.sendText('   '), /Chưa nhập/);
  assert.throws(() => A.sendText('x'.repeat(MAX_TEXT + 1)), /Tối đa/);
});

test('ten file nguy hiem duoc lam sach', async () => {
  const { A, itemsB } = await setup();
  A.send([randomFile('../../etc/passwd', 3), randomFile('con\u0000trol.txt', 3)]);
  await until(() => itemsB[0]?.status === 'done');
  assert.equal(itemsB[0].files[0].name, '_.._etc_passwd');
  assert.equal(itemsB[0].files[1].name, 'con_trol.txt');
});

test('zip: ten trung duoc danh so, cau truc hop le', async () => {
  assert.deepEqual(uniqueNames(['a.txt', 'A.txt', 'a.txt', 'b']), ['a.txt', 'A (2).txt', 'a (3).txt', 'b']);
  const data = new TextEncoder().encode('xin chào');
  const crc = crc32Final(crc32Update(CRC_INIT, data));
  const zip = await bytesOf(buildZip([{ name: 'chào.txt', blob: new Blob([data]), crc }, { name: 'e', blob: new Blob([]), crc: 0 }]));
  const dv = new DataView(zip.buffer);
  assert.equal(dv.getUint32(0, true), 0x04034b50);
  assert.equal(dv.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(dv.getUint16(zip.length - 22 + 10, true), 2);
});

test('zip tu kho: tai tung file, CRC dung, ten trung danh so, bao tien do', async () => {
  const store = { u1: 'xin chào', u2: 'B'.repeat(70_000), u3: '' };
  const fetchFn = async (url) => new Response(new Blob([store[url]]), { status: 200 });
  const files = [{ name: 'a.txt', url: 'u1' }, { name: 'a.txt', url: 'u2' }, { name: 'rỗng.bin', url: 'u3' }]
    .map((f) => ({ ...f, size: new TextEncoder().encode(store[f.url]).length }));
  const seen = [];
  const zip = await bytesOf(await zipRemoteFiles(files, { fetchFn, onProgress: (d, t) => seen.push([d, t]) }));
  const total = files.reduce((s, f) => s + f.size, 0);
  assert.deepEqual(seen.at(-1), [total, total]);
  const dv = new DataView(zip.buffer);
  const end = zip.length - 22;
  assert.equal(dv.getUint32(end, true), 0x06054b50);
  assert.equal(dv.getUint16(end + 10, true), 3);
  // Walk the central directory: names and CRCs
  let p = dv.getUint32(end + 16, true);
  const got = [];
  for (let i = 0; i < 3; i++) {
    const n = dv.getUint16(p + 28, true);
    got.push([new TextDecoder().decode(zip.subarray(p + 46, p + 46 + n)), dv.getUint32(p + 16, true)]);
    p += 46 + n;
  }
  const crcOf = (t) => crc32Final(crc32Update(CRC_INIT, new TextEncoder().encode(t)));
  assert.deepEqual(got, [['a.txt', crcOf(store.u1)], ['a (2).txt', crcOf(store.u2)], ['rỗng.bin', crcOf('')]]);
});

test('zip tu kho: loi mang / HTTP bao ro ten file; qua 4 GB bi tu choi', async () => {
  const files = [{ name: 'x.pdf', size: 3, url: 'u' }];
  await assert.rejects(zipRemoteFiles(files, { fetchFn: async () => { throw new TypeError('Failed to fetch'); } }), /x\.pdf.*lần lượt/);
  await assert.rejects(zipRemoteFiles(files, { fetchFn: async () => new Response('', { status: 404 }) }), /x\.pdf.*404/);
  await assert.rejects(zipRemoteFiles([{ name: 'big', size: 5 * 1024 ** 3, url: 'u' }], { fetchFn: async () => assert.fail() }), /4 GB/);
});

test('gui link kho R2 qua kenh ma hoa; link sai dinh dang bi bo qua', async () => {
  const { A, itemsA, itemsB } = await setup();
  const token = 'a'.repeat(43);
  A.sendCloud([{ id: 'x', name: 'phim 4K.mp4', size: 5_000_000_000, type: 'video/mp4', token, expiresAt: '2026-11-07T17:00:00Z' }]);
  await until(() => itemsB.length === 1);
  assert.equal(itemsA[0].kind, 'cloud');
  assert.equal(itemsB[0].kind, 'cloud');
  assert.equal(itemsB[0].dir, 'in');
  assert.equal(itemsB[0].files[0].token, token);
  assert.equal(itemsB[0].files[0].size, 5_000_000_000);
  assert.equal(itemsB[0].total, 5_000_000_000);
  // Malformed token (e.g. a weird URL pasted in): not shown
  A.sendCloud([{ name: 'x', size: 1, token: 'https://evil.example/x' }]);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(itemsB.length, 1);
});

test('gioi han nhan phu thuoc may gui da xac minh hay chua', async () => {
  const { A, B, itemsA, itemsB } = await setup();
  A.limits = { ...LIMITS, maxSend: 64 * 1024 * 1024 };
  B.limits.maxReceive = 64 * 1024 * 1024; // the server reports device A as verified
  A.send([randomFile('lon', LIMITS.maxTransfer + 10)]);
  await until(() => itemsA[0]?.status === 'done');
  assert.equal(itemsB[0].status, 'done');
});

test('namePasted: screenshots get a dated name, real names are kept', async () => {
  const { namePasted } = await import('../src/file-transfer/format.js');
  const d = new Date(2026, 11, 8, 15, 30, 12);
  const out = namePasted([
    new File(['a'], 'image.png', { type: 'image/png' }),
    new File(['b'], '', { type: 'image/jpeg' }),
    new File(['c'], 'bao-cao.pdf', { type: 'application/pdf' }),
  ], d);
  assert.deepEqual(out.map((f) => f.name), ['anh-dan-20261208-153012.png', 'anh-dan-20261208-153012-2.jpg', 'bao-cao.pdf']);
  assert.equal(out[0].type, 'image/png');
  assert.equal(await out[1].text(), 'b');
});
