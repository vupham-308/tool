// The kinds of static QR: form fields, how the content is built, what is missing, a file name, an optional caption.
import { BANKS, email, event, geo, noAccents, parseLatLng, sms, tel, vcard, vietQr, vietQrProblem, wifi } from './payload.js';

const pad = (n) => String(n).padStart(2, '0');
const localInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const money = (v) => (String(v || '').replace(/\D/g, '') ? Number(String(v).replace(/\D/g, '')).toLocaleString('vi-VN') + ' đ' : '');
export const bankOf = (bin) => BANKS.find((b) => b.bin === bin);

/** "Ôn tập HCM 202!" -> "on-tap-hcm-202" (file names). */
export const slug = (s) => noAccents(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'qr';

export const KINDS = [
  {
    id: 'text', name: 'Link / văn bản', icon: 'link',
    fields: [{ k: 'text', label: 'Link hoặc văn bản', type: 'textarea', placeholder: 'https://… hoặc bất kỳ nội dung nào', rows: 4 }],
    initial: { text: '' },
    build: (v) => v.text,
    problem: (v) => (!v.text?.trim() ? 'Nhập link hoặc văn bản.' : ''),
    hint: (v) => (/^(?!https?:)[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(v.text?.trim() || '') ? 'Thêm https:// ở đầu để điện thoại mở như một đường link.' : ''),
    file: (v) => slug(v.text?.replace(/^https?:\/\/(www\.)?/, '')),
  },
  {
    id: 'vietqr', name: 'Chuyển khoản (VietQR)', icon: 'bank',
    fields: [
      { k: 'bin', label: 'Ngân hàng', type: 'bank' },
      { k: 'account', label: 'Số tài khoản', type: 'text', placeholder: 'vd. 0123456789', inputMode: 'numeric' },
      { k: 'owner', label: 'Tên chủ tài khoản', type: 'text', placeholder: 'Chỉ để ghi dưới mã (không nằm trong mã)' },
      { k: 'amount', label: 'Số tiền (đ, để trống = người chuyển tự nhập)', type: 'money', placeholder: 'vd. 100.000' },
      { k: 'message', label: 'Nội dung chuyển khoản', type: 'text', placeholder: 'vd. Thanh toan don 123', maxLength: 50 },
      { k: 'caption', label: 'Ghi ngân hàng, số tài khoản, tên dưới mã', type: 'checkbox' },
    ],
    initial: { bin: '970436', account: '', owner: '', amount: '', message: '', caption: true },
    build: (v) => vietQr(v),
    problem: vietQrProblem,
    hint: (v) => (v.message && noAccents(v.message) !== v.message ? 'Nội dung sẽ được bỏ dấu (ngân hàng không nhận chữ có dấu).' : ''),
    caption: (v) => (v.caption ? [bankOf(v.bin)?.short, v.account, noAccents(v.owner).toUpperCase(), money(v.amount)].filter(Boolean).join(' · ') : ''),
    file: (v) => slug('vietqr-' + (bankOf(v.bin)?.short || '') + '-' + v.account),
  },
  {
    id: 'wifi', name: 'Wi-Fi', icon: 'wifi',
    fields: [
      { k: 'ssid', label: 'Tên mạng (SSID)', type: 'text', placeholder: 'vd. Nha Kai 5G' },
      { k: 'security', label: 'Bảo mật', type: 'select', options: { WPA: 'WPA / WPA2 / WPA3', WEP: 'WEP (cũ)', nopass: 'Không mật khẩu' } },
      { k: 'password', label: 'Mật khẩu', type: 'password', hideIf: (v) => v.security === 'nopass' },
      { k: 'hidden', label: 'Mạng ẩn (không phát tên)', type: 'checkbox' },
    ],
    initial: { ssid: '', security: 'WPA', password: '', hidden: false },
    build: wifi,
    problem: (v) => (!v.ssid?.trim() ? 'Nhập tên mạng.' : v.security !== 'nopass' && !v.password ? 'Nhập mật khẩu Wi-Fi.' : ''),
    caption: (v) => (v.ssid ? 'Wi-Fi: ' + v.ssid : ''),
    file: (v) => slug('wifi-' + v.ssid),
  },
  {
    id: 'vcard', name: 'Danh thiếp (vCard)', icon: 'card',
    fields: [
      { k: 'last', label: 'Họ', type: 'text', half: true },
      { k: 'first', label: 'Tên', type: 'text', half: true },
      { k: 'phone', label: 'Điện thoại', type: 'tel', half: true },
      { k: 'phone2', label: 'Điện thoại công ty', type: 'tel', half: true },
      { k: 'email', label: 'Email', type: 'email', half: true },
      { k: 'url', label: 'Website', type: 'url', half: true },
      { k: 'org', label: 'Công ty', type: 'text', half: true },
      { k: 'title', label: 'Chức danh', type: 'text', half: true },
      { k: 'address', label: 'Địa chỉ', type: 'text' },
      { k: 'note', label: 'Ghi chú', type: 'textarea', rows: 2 },
    ],
    initial: { first: '', last: '', phone: '', phone2: '', email: '', url: '', org: '', title: '', address: '', note: '' },
    build: vcard,
    problem: (v) => (!(v.first || v.last || v.org)?.trim() ? 'Nhập tên (hoặc công ty).' : ''),
    file: (v) => slug('vcard-' + [v.last, v.first].filter(Boolean).join(' ')),
  },
  {
    id: 'email', name: 'Email', icon: 'mail',
    fields: [
      { k: 'to', label: 'Gửi tới', type: 'email', placeholder: 'ten@vidu.com' },
      { k: 'subject', label: 'Tiêu đề', type: 'text' },
      { k: 'body', label: 'Nội dung', type: 'textarea', rows: 3 },
    ],
    initial: { to: '', subject: '', body: '' },
    build: email,
    problem: (v) => (!/^\S+@\S+\.\S+$/.test(v.to?.trim() || '') ? 'Nhập địa chỉ email.' : ''),
    file: (v) => slug('email-' + v.to),
  },
  {
    id: 'sms', name: 'Tin nhắn SMS', icon: 'sms',
    fields: [
      { k: 'phone', label: 'Số điện thoại', type: 'tel' },
      { k: 'message', label: 'Nội dung', type: 'textarea', rows: 3 },
    ],
    initial: { phone: '', message: '' },
    build: sms,
    problem: (v) => (String(v.phone || '').replace(/\D/g, '').length < 3 ? 'Nhập số điện thoại.' : ''),
    file: (v) => slug('sms-' + v.phone),
  },
  {
    id: 'tel', name: 'Gọi điện', icon: 'phone',
    fields: [{ k: 'phone', label: 'Số điện thoại', type: 'tel', placeholder: 'vd. 0901234567' }],
    initial: { phone: '' },
    build: tel,
    problem: (v) => (String(v.phone || '').replace(/\D/g, '').length < 3 ? 'Nhập số điện thoại.' : ''),
    caption: (v) => v.phone || '',
    file: (v) => slug('tel-' + v.phone),
  },
  {
    id: 'geo', name: 'Vị trí', icon: 'pin',
    fields: [
      { k: 'where', label: 'Toạ độ hoặc link Google Maps', type: 'text', placeholder: 'vd. 21.0285, 105.8542  hoặc  https://maps.google.com/…@21.02,105.85' },
      { k: 'label', label: 'Tên địa điểm', type: 'text' },
      { k: 'asLink', label: 'Dạng link Google Maps (mở được trên mọi điện thoại)', type: 'checkbox' },
    ],
    initial: { where: '', label: '', asLink: true },
    build: (v) => { const p = parseLatLng(v.where); return p ? geo({ ...p, label: v.label, asLink: v.asLink }) : ''; },
    problem: (v) => (!parseLatLng(v.where) ? 'Nhập toạ độ dạng "vĩ độ, kinh độ" hoặc dán link Google Maps có toạ độ.' : ''),
    caption: (v) => v.label || '',
    file: (v) => slug('vi-tri-' + (v.label || v.where)),
  },
  {
    id: 'event', name: 'Sự kiện lịch', icon: 'calendar',
    fields: [
      { k: 'title', label: 'Tên sự kiện', type: 'text' },
      { k: 'start', label: 'Bắt đầu', type: 'datetime-local', half: true },
      { k: 'end', label: 'Kết thúc', type: 'datetime-local', half: true },
      { k: 'location', label: 'Địa điểm', type: 'text' },
      { k: 'description', label: 'Mô tả', type: 'textarea', rows: 2 },
    ],
    initial: () => {
      const s = new Date();
      s.setMinutes(0, 0, 0);
      s.setHours(s.getHours() + 1);
      return { title: '', start: localInput(s), end: localInput(new Date(s.getTime() + 3600e3)), location: '', description: '' };
    },
    build: event,
    problem: (v) => (!v.title?.trim() ? 'Nhập tên sự kiện.' : !v.start ? 'Chọn thời gian bắt đầu.' : v.end && v.end < v.start ? 'Kết thúc trước khi bắt đầu.' : ''),
    caption: (v) => v.title || '',
    file: (v) => slug('su-kien-' + v.title),
  },
];

export const initialOf = (kind) => (typeof kind.initial === 'function' ? kind.initial() : { ...kind.initial });

export const BULK_MAX = 500;

/** Lines "content" or "name | content" -> [{ name, text }]. */
export function parseBulk(src) {
  return String(src || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, BULK_MAX).map((l, i) => {
    const bar = l.indexOf('|');
    const name = bar > 0 ? l.slice(0, bar).trim() : '';
    const text = bar > 0 ? l.slice(bar + 1).trim() : l;
    return { name: name || String(i + 1).padStart(3, '0') + '-' + slug(text), text, caption: name };
  });
}

