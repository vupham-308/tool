import '../shared/toolbox.css';
import { readAuth } from '../shared/toolbox.js';
import './home.css';

const now = new Date();
const h = now.getHours();
const hello = h < 5 ? 'Khuya rồi đó' : h < 11 ? 'Chào buổi sáng' : h < 13 ? 'Chào buổi trưa'
  : h < 18 ? 'Chào buổi chiều' : h < 23 ? 'Chào buổi tối' : 'Khuya rồi đó';
const DAYS = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
document.getElementById('today').textContent = `${DAYS[now.getDay()]}, ${now.getDate()} tháng ${now.getMonth() + 1}.`;

function paint() {
  const user = readAuth()?.user;
  const name = user ? (user.displayName || user.email.split('@')[0]) : '';
  document.getElementById('greet').textContent = name ? `${hello}, ${name}.` : `${hello}.`;
  const verified = user && (user.role === 'VERIFIED_USER' || user.role === 'ADMIN');
  document.getElementById('send-limit').textContent = verified ? 'Gửi file lớn, lưu trên mây' : 'Tối đa 100 MB';
}
paint();
window.addEventListener('tb-auth', paint);

// Keys 1, 2, 3 open a tool quickly
document.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (/^(input|textarea|select)$/i.test(e.target.tagName) || e.target.isContentEditable) return;
  const a = document.querySelector(`.tool[data-key="${e.key}"]`);
  if (a) a.click();
});
