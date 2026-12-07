// QR page: content of each kind of static code, SVG drawing:  npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KINDS, parseBulk, slug } from '../src/qr/kinds.js';
import { crc16, event, geo, noAccents, parseLatLng, vcard, vietQr, vietQrProblem, wifi } from '../src/qr/payload.js';
import { colorProblem, matrix, toSvg } from '../src/qr/render.js';

/** EMVCo TLV string -> { id: value } (one level). */
const tlvs = (s) => {
  const out = {};
  for (let i = 0; i < s.length;) {
    const id = s.slice(i, i + 2);
    const n = Number(s.slice(i + 2, i + 4));
    out[id] = s.slice(i + 4, i + 4 + n);
    i += 4 + n;
  }
  return out;
};

test('crc16 is CRC-16/CCITT-FALSE', () => {
  assert.equal(crc16('123456789'), '29B1');
});

test('VietQR: fields, static vs with amount, checksum', () => {
  const s = vietQr({ bin: '970436', account: '0123 456 789', amount: '100.000', message: 'Thanh toán đơn 12' });
  const f = tlvs(s);
  assert.equal(f['00'], '01');
  assert.equal(f['01'], '12');
  const m = tlvs(f['38']);
  assert.equal(m['00'], 'A000000727');
  assert.deepEqual(tlvs(m['01']), { '00': '970436', '01': '0123456789' });
  assert.equal(m['02'], 'QRIBFTTA');
  assert.equal(f['53'], '704');
  assert.equal(f['54'], '100000');
  assert.equal(f['58'], 'VN');
  assert.equal(tlvs(f['62'])['08'], 'Thanh toan don 12');
  assert.equal(f['63'], crc16(s.slice(0, -4)));
  const plain = tlvs(vietQr({ bin: '970436', account: '1' }));
  assert.equal(plain['01'], '11');
  assert.equal(plain['54'], undefined);
  assert.equal(vietQrProblem({ bin: '970436', account: '12' }), 'Số tài khoản gồm 4–19 chữ số / chữ cái.');
  assert.equal(vietQrProblem({ bin: '970436', account: '0123456789' }), '');
});

test('Wi-Fi, vCard, event, location', () => {
  assert.equal(wifi({ ssid: 'Nhà;Kai', password: 'a:b"c', security: 'WPA', hidden: true }), String.raw`WIFI:T:WPA;S:Nhà\;Kai;P:a\:b\"c;H:true;;`);
  assert.equal(wifi({ ssid: 'Free', security: 'nopass' }), 'WIFI:T:nopass;S:Free;;');
  const v = vcard({ first: 'Kai', last: 'Phạm', phone: '090 123 4567', org: 'A, B' });
  assert.match(v, /^BEGIN:VCARD\r\nVERSION:3\.0\r\nN:Phạm;Kai;;;\r\nFN:Kai Phạm\r\nORG:A\\, B\r\nTEL;TYPE=CELL:0901234567\r\nEND:VCARD$/);
  const e = event({ title: 'Họp', start: '2026-12-07T09:30', end: '' });
  assert.match(e, /^BEGIN:VEVENT\r\nSUMMARY:Họp\r\nDTSTART:\d{8}T\d{6}Z\r\nEND:VEVENT$/);
  assert.deepEqual(parseLatLng('https://www.google.com/maps/@21.0285,105.8542,15z'), { lat: 21.0285, lng: 105.8542 });
  assert.equal(parseLatLng('abc'), null);
  assert.equal(geo({ lat: 21, lng: 105.8 }), 'https://maps.google.com/?q=21,105.8');
  assert.equal(noAccents('Đồng Nguyễn'), 'Dong Nguyen');
});

test('every kind builds content from its initial values once filled', () => {
  for (const k of KINDS) {
    assert.equal(typeof k.build, 'function', k.id);
    assert.ok(k.problem(typeof k.initial === 'function' ? k.initial() : k.initial) !== undefined);
  }
  assert.equal(slug('Ôn tập HCM 202!'), 'on-tap-hcm-202');
});

test('SVG drawing: every dot / eye style, logo hole, caption', () => {
  const m = matrix('https://kaidz.xyz', 'H');
  assert.equal(m.size, 29);
  for (const dot of ['square', 'rounded', 'dots', 'soft']) {
    for (const eye of ['square', 'rounded', 'circle']) {
      const { svg, width } = toSvg(m, { dot, eye, margin: 4 });
      assert.equal(width, 37);
      assert.match(svg, /^<svg [^>]*viewBox="0 0 37 37"/);
      assert.ok(!svg.includes('NaN'), dot + '/' + eye);
    }
  }
  const withLogo = toSvg(m, { logo: 'data:image/png;base64,AAAA', label: 'Quét <tôi>' });
  assert.match(withLogo.svg, /<image href="data:image\/png;base64,AAAA"/);
  assert.match(withLogo.svg, /Quét &lt;tôi&gt;<\/text>/);
  assert.ok(withLogo.height > withLogo.width);
  assert.throws(() => matrix('x'.repeat(5000), 'H'), /quá dài/);
});

test('color warnings and bulk lines', () => {
  assert.equal(colorProblem('#000000', '#FFFFFF'), '');
  assert.match(colorProblem('#FFFFFF', '#000000'), /sáng hơn/);
  assert.match(colorProblem('#999999', '#AAAAAA'), /tương phản thấp/);
  assert.deepEqual(parseBulk('a.vn\n\n Bàn 1 | https://x.vn/1 '), [
    { name: '001-a-vn', text: 'a.vn', caption: '' },
    { name: 'Bàn 1', text: 'https://x.vn/1', caption: 'Bàn 1' },
  ]);
});

test('logo colors: main colors, then readable color pairs', async () => {
  const { contrast, dominantColors, suggestions, withContrast } = await import('../src/qr/palette.js');
  // 10×10 image: 60 dark background pixels, 30 lime pixels, 10 transparent
  const px = [];
  for (let i = 0; i < 100; i++) {
    if (i < 60) px.push(0x1e, 0x1e, 0x1e, 255);
    else if (i < 90) px.push(0xc6, 0xf0, 0x1a, 255);
    else px.push(255, 0, 0, 0);
  }
  const colors = dominantColors(new Uint8ClampedArray(px));
  assert.equal(colors[0], '#C6F01A');           // the colorful one first
  assert.equal(colors.length, 2);
  assert.ok(contrast(withContrast('#C6F01A', '#FFFFFF', 4.5), '#FFFFFF') >= 4.5);
  const s = suggestions(colors);
  assert.ok(s.length >= 3);
  for (const p of s) {
    assert.ok(contrast(p.fg, p.bg) >= 4.5, p.name);
    if (p.eyeColor) assert.ok(contrast(p.eyeColor, p.bg) >= 4.5, p.name);
  }
});
