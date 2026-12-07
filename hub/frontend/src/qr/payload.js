// What goes inside a static QR: the text each kind of code carries. Pure, no DOM: tested in test/qr.test.js.
// A static QR holds the content itself (no redirect link), so it works forever and nothing is tracked.

/** Vietnamese letters -> plain ASCII ("Nguyễn Văn Á" -> "Nguyen Van A"). Banks reject accents in VietQR. */
export const noAccents = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');

/* ---------------- VietQR (NAPAS, EMVCo merchant-presented QR) ---------------- */

/** Banks in the NAPAS 247 network: short name, full name, BIN (6 digits). */
export const BANKS = [
  ['Vietcombank', 'Ngoại thương Việt Nam', '970436'],
  ['VietinBank', 'Công thương Việt Nam', '970415'],
  ['BIDV', 'Đầu tư và Phát triển Việt Nam', '970418'],
  ['Agribank', 'Nông nghiệp và Phát triển Nông thôn', '970405'],
  ['Techcombank', 'Kỹ thương Việt Nam', '970407'],
  ['MB', 'Quân đội', '970422'],
  ['ACB', 'Á Châu', '970416'],
  ['VPBank', 'Việt Nam Thịnh Vượng', '970432'],
  ['TPBank', 'Tiên Phong', '970423'],
  ['Sacombank', 'Sài Gòn Thương Tín', '970403'],
  ['HDBank', 'Phát triển TP.HCM', '970437'],
  ['VIB', 'Quốc tế', '970441'],
  ['SHB', 'Sài Gòn - Hà Nội', '970443'],
  ['Eximbank', 'Xuất Nhập khẩu', '970431'],
  ['MSB', 'Hàng Hải', '970426'],
  ['OCB', 'Phương Đông', '970448'],
  ['SeABank', 'Đông Nam Á', '970440'],
  ['LPBank', 'Lộc Phát Việt Nam', '970449'],
  ['SCB', 'Sài Gòn', '970429'],
  ['Nam A Bank', 'Nam Á', '970428'],
  ['Bac A Bank', 'Bắc Á', '970409'],
  ['ABBANK', 'An Bình', '970425'],
  ['VietABank', 'Việt Á', '970427'],
  ['PVcomBank', 'Đại Chúng Việt Nam', '970412'],
  ['BaoViet Bank', 'Bảo Việt', '970438'],
  ['Saigonbank', 'Sài Gòn Công Thương', '970400'],
  ['Kienlongbank', 'Kiên Long', '970452'],
  ['NCB', 'Quốc Dân', '970419'],
  ['PGBank', 'Thịnh vượng và Phát triển', '970430'],
  ['VietBank', 'Việt Nam Thương Tín', '970433'],
  ['BVBank', 'Bản Việt', '970454'],
  ['DongA Bank', 'Đông Á', '970406'],
  ['GPBank', 'Dầu khí Toàn cầu', '970408'],
  ['Shinhan Bank', 'Shinhan Việt Nam', '970424'],
  ['Woori Bank', 'Woori Việt Nam', '970457'],
  ['UOB', 'United Overseas Bank', '970458'],
  ['Public Bank', 'Public Bank Việt Nam', '970439'],
  ['CIMB', 'CIMB Việt Nam', '422589'],
  ['Cake', 'Cake by VPBank', '546034'],
  ['Ubank', 'Ubank by VPBank', '546035'],
].map(([short, name, bin]) => ({ short, name, bin }));

const tlv = (id, value) => {
  const v = String(value);
  return id + String(v.length).padStart(2, '0') + v;
};

/** CRC-16/CCITT-FALSE (poly 0x1021, start 0xFFFF): the checksum EMVCo QR codes end with. */
export function crc16(s) {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let k = 0; k < 8; k++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * VietQR transfer code: any Vietnamese banking app scans it and fills in bank, account, amount and message.
 * { bin, account, amount?, message? }
 */
export function vietQr({ bin, account, amount, message }) {
  const acc = String(account || '').replace(/\s/g, '');
  const amt = String(amount || '').replace(/\D/g, '').replace(/^0+/, '');
  const msg = noAccents(message).replace(/[^\x20-\x7E]/g, '').trim().slice(0, 50);
  const merchant = tlv('00', 'A000000727') + tlv('01', tlv('00', bin) + tlv('01', acc)) + tlv('02', 'QRIBFTTA');
  let s = tlv('00', '01') + tlv('01', amt ? '12' : '11') + tlv('38', merchant) + tlv('53', '704');
  if (amt) s += tlv('54', amt);
  s += tlv('58', 'VN');
  if (msg) s += tlv('62', tlv('08', msg));
  s += '6304';
  return s + crc16(s);
}

export function vietQrProblem({ bin, account, amount }) {
  if (!/^\d{6}$/.test(String(bin || ''))) return 'Chọn ngân hàng.';
  if (!/^[A-Za-z0-9]{4,19}$/.test(String(account || '').replace(/\s/g, ''))) return 'Số tài khoản gồm 4–19 chữ số / chữ cái.';
  if (String(amount || '').replace(/\D/g, '').length > 13) return 'Số tiền quá lớn.';
  return '';
}

/* ---------------- Wi-Fi ---------------- */

const wifiEsc = (s) => String(s || '').replace(/([\\;,:"])/g, '\\$1');

/** Phones join the network when scanning. security: WPA | WEP | nopass. */
export function wifi({ ssid, password, security = 'WPA', hidden = false }) {
  const parts = ['T:' + (security === 'nopass' ? 'nopass' : security), 'S:' + wifiEsc(ssid)];
  if (security !== 'nopass') parts.push('P:' + wifiEsc(password));
  if (hidden) parts.push('H:true');
  return 'WIFI:' + parts.join(';') + ';;';
}

/* ---------------- vCard (contact) ---------------- */

const vEsc = (s) => String(s || '').trim().replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

export function vcard({ first, last, org, title, phone, phone2, email, url, address, note }) {
  const lines = ['BEGIN:VCARD', 'VERSION:3.0', `N:${vEsc(last)};${vEsc(first)};;;`, `FN:${vEsc([first, last].filter(Boolean).join(' ') || org)}`];
  if (org) lines.push('ORG:' + vEsc(org));
  if (title) lines.push('TITLE:' + vEsc(title));
  if (phone) lines.push('TEL;TYPE=CELL:' + String(phone).replace(/[^\d+]/g, ''));
  if (phone2) lines.push('TEL;TYPE=WORK:' + String(phone2).replace(/[^\d+]/g, ''));
  if (email) lines.push('EMAIL:' + String(email).trim());
  if (url) lines.push('URL:' + String(url).trim());
  if (address) lines.push('ADR:;;' + vEsc(address) + ';;;;');
  if (note) lines.push('NOTE:' + vEsc(note));
  lines.push('END:VCARD');
  return lines.join('\r\n');
}

/* ---------------- email, SMS, phone ---------------- */

export function email({ to, subject, body }) {
  const q = [subject && 'subject=' + encodeURIComponent(subject), body && 'body=' + encodeURIComponent(body)].filter(Boolean);
  return 'mailto:' + String(to || '').trim() + (q.length ? '?' + q.join('&') : '');
}

export const sms = ({ phone, message }) => 'SMSTO:' + String(phone || '').replace(/[^\d+]/g, '') + ':' + String(message || '');
export const tel = ({ phone }) => 'tel:' + String(phone || '').replace(/[^\d+]/g, '');

/* ---------------- location ---------------- */

/** lat / lng in degrees. asLink: a Google Maps link (opens on every phone) instead of geo: (Android apps). */
export function geo({ lat, lng, label, asLink = true }) {
  const la = Number(lat);
  const ln = Number(lng);
  if (asLink) return 'https://maps.google.com/?q=' + la + ',' + ln;
  return 'geo:' + la + ',' + ln + (label ? '?q=' + la + ',' + ln + '(' + encodeURIComponent(label) + ')' : '');
}

/** Reads "lat, lng" or a Google Maps link (…@21.02,105.83… or ?q=21.02,105.83). */
export function parseLatLng(s) {
  const m = /(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)/.exec(String(s || ''));
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/* ---------------- calendar event ---------------- */

/** "2026-12-07T09:30" (local time from <input type=datetime-local>) -> "20261207T023000Z". */
export function icsTime(local) {
  const d = new Date(local);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

export function event({ title, start, end, location, description }) {
  const lines = ['BEGIN:VEVENT', 'SUMMARY:' + vEsc(title)];
  const s = icsTime(start);
  const e = icsTime(end);
  if (s) lines.push('DTSTART:' + s);
  if (e) lines.push('DTEND:' + e);
  if (location) lines.push('LOCATION:' + vEsc(location));
  if (description) lines.push('DESCRIPTION:' + vEsc(description));
  lines.push('END:VEVENT');
  return lines.join('\r\n');
}
