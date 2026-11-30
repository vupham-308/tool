// "My account" page: profile (display name), password change and signed-in devices of the current user.
// Calls user-service /api/me through the gateway with the shared sign-in (sessionStorage['tb-auth']).
import '../shared/toolbox.css';
import { readAuth } from '../shared/toolbox.js';
import { api, USERS } from '../admin/api.js';
import '../admin/admin.css';
import './account.css';

const ROLES = { ADMIN: 'Quản trị', VERIFIED_USER: 'Đã xác minh', USER: 'Chưa xác minh' };
const MIN_PASSWORD = 8;
const ME = USERS + '/api/me';

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DT = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fullDate = (iso) => (iso ? DT.format(new Date(iso)) : '—');

function rel(iso) {
  if (!iso) return '—';
  const d = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(d);
  const t = a < 60 ? 'vài giây' : a < 3600 ? `${Math.round(a / 60)} phút` : a < 86400 ? `${Math.round(a / 3600)} giờ`
    : a < 86400 * 45 ? `${Math.round(a / 86400)} ngày` : null;
  if (!t) return fullDate(iso);
  return d < 0 ? `${t} trước` : `còn ${t}`;
}

/* ---------------- toast + confirm ---------------- */
let toastTimer;
function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.toggle('bad', bad);
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 3200);
}

const dlg = $('#dlg');
/** Confirmation dialog; resolves true when confirmed. */
function confirmDialog(title, html, ok) {
  dlg.innerHTML = `
    <form method="dialog" class="adm-form">
      <h2>${esc(title)}</h2>
      <p>${html}</p>
      <div class="adm-dlg-actions">
        <button type="button" class="adm-btn ghost" value="cancel" data-close>Huỷ</button>
        <button type="submit" class="adm-btn danger" value="ok">${esc(ok)}</button>
      </div>
    </form>`;
  $('[data-close]', dlg).addEventListener('click', () => dlg.close('cancel'));
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'ok'), { once: true });
    dlg.returnValue = '';
    dlg.showModal();
  });
}

/** Shows an error inside a form (or hides it). */
function formError(form, msg) {
  const p = $('.adm-err', form);
  p.textContent = msg || '';
  p.hidden = !msg;
}

/* ---------------- profile ---------------- */
async function loadProfile() {
  const me = await api(ME);
  $('#facts').innerHTML = `
    <div><dt>Email</dt><dd>${esc(me.email)}</dd></div>
    <div><dt>Vai trò</dt><dd><span class="adm-role r-${esc(me.role)}">${esc(ROLES[me.role] || me.role)}</span></dd></div>
    <div><dt>Tạo tài khoản</dt><dd>${esc(fullDate(me.createdAt))}</dd></div>
    <div><dt>Đăng nhập gần nhất</dt><dd>${esc(fullDate(me.lastLoginAt))}</dd></div>`;
  $('#profile').displayName.value = me.displayName;
  $('#password').username.value = me.email;   // lets password managers attach the new password to the right account
}

/** Keeps the top bar (and other open tabs of this browser tab's session) in sync with the new name. */
function updateStoredName(displayName) {
  try {
    const s = JSON.parse(sessionStorage.getItem('tb-auth') || 'null');
    if (!s?.user) return;
    s.user.displayName = displayName;
    sessionStorage.setItem('tb-auth', JSON.stringify(s));
    window.dispatchEvent(new CustomEvent('tb-auth', { detail: { source: 'account' } }));
  } catch { /* storage blocked */ }
}

$('#profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const name = form.displayName.value.trim();
  if (!name) { formError(form, 'Nhập tên hiển thị.'); return; }
  const btn = $('button[type=submit]', form);
  btn.disabled = true;
  formError(form, '');
  try {
    const me = await api(ME, { method: 'PATCH', body: { displayName: name } });
    form.displayName.value = me.displayName;
    updateStoredName(me.displayName);
    toast('Đã lưu tên hiển thị.');
  } catch (ex) {
    formError(form, ex.message);
  } finally {
    btn.disabled = false;
  }
});

/* ---------------- password ---------------- */
$('#password').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  const current = form.current.value;
  const next = form.next.value;
  if (!current) { formError(form, 'Nhập mật khẩu hiện tại.'); return; }
  if (next.length < MIN_PASSWORD) { formError(form, `Mật khẩu mới phải có ít nhất ${MIN_PASSWORD} ký tự.`); return; }
  if (next !== form.again.value) { formError(form, 'Hai lần nhập mật khẩu mới không khớp.'); return; }
  if (next === current) { formError(form, 'Mật khẩu mới phải khác mật khẩu hiện tại.'); return; }
  const btn = $('button[type=submit]', form);
  btn.disabled = true;
  formError(form, '');
  try {
    await api(ME + '/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
    form.reset();
    form.username.value = readAuth()?.user?.email || '';
    toast('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.');
    // The current access token is no longer valid: the next call refreshes it automatically (api.js retries on 401)
    loadSessions();
  } catch (ex) {
    formError(form, ex.message);
  } finally {
    btn.disabled = false;
  }
});

/* ---------------- devices ---------------- */
async function loadSessions() {
  const box = $('#sessions');
  let list;
  try {
    list = await api(ME + '/sessions');
  } catch (ex) {
    if (ex.status === 401) return gate();
    box.innerHTML = `<div class="adm-fail"><b>Không tải được danh sách thiết bị.</b><span>${esc(ex.message)}</span></div>`;
    return;
  }
  const others = list.filter((s) => !s.current);
  $('#revokeOthers').hidden = !others.length;
  box.innerHTML = `<ul class="adm-sessions acc-sessions">${list.map((s) => `
    <li>
      <div>
        <b>${esc(s.deviceName || 'Thiết bị không rõ')}${s.current ? ' <span class="adm-chip">thiết bị này</span>' : ''}</b>
        <span>${esc(s.ip || '')} · dùng ${esc(rel(s.lastUsedAt))} · đăng nhập ${esc(fullDate(s.createdAt))}</span>
      </div>
      ${s.current ? '' : `<button type="button" class="adm-btn ghost sm danger" data-id="${esc(s.id)}" data-name="${esc(s.deviceName || 'thiết bị này')}">Đăng xuất</button>`}
    </li>`).join('')}</ul>`;
}

$('#sessions').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-id]');
  if (!b) return;
  const ok = await confirmDialog('Đăng xuất thiết bị?',
    `<b>${esc(b.dataset.name)}</b> sẽ phải đăng nhập lại (chậm nhất sau 15 phút).`, 'Đăng xuất');
  if (!ok) return;
  b.disabled = true;
  try {
    await api(`${ME}/sessions/${b.dataset.id}`, { method: 'DELETE' });
    toast('Đã đăng xuất thiết bị.');
    loadSessions();
  } catch (ex) {
    toast(ex.message, true);
    b.disabled = false;
  }
});

$('#revokeOthers').addEventListener('click', async () => {
  const ok = await confirmDialog('Đăng xuất mọi thiết bị khác?',
    'Tất cả thiết bị trừ thiết bị này sẽ phải đăng nhập lại (chậm nhất sau 15 phút).', 'Đăng xuất tất cả');
  if (!ok) return;
  try {
    await api(ME + '/sessions', { method: 'DELETE' });
    toast('Đã đăng xuất mọi thiết bị khác.');
    loadSessions();
  } catch (ex) {
    toast(ex.message, true);
  }
});

/* ---------------- sign-in gate ---------------- */
let shownFor = null;   // user id currently shown, avoids reloading when only the token was refreshed

async function gate() {
  const user = readAuth()?.user;
  const g = $('#gate');
  const app = $('#app');
  if (!user) {
    shownFor = null;
    app.hidden = true;
    g.hidden = false;
    if (dlg.open) dlg.close('cancel');
    g.innerHTML = '<h2>Cần đăng nhập</h2><p>Đăng nhập ở góc trên bên phải để xem và sửa tài khoản.</p>';
    return;
  }
  if (shownFor === user.id) return;
  shownFor = user.id;
  g.hidden = true;
  app.hidden = false;
  try {
    await loadProfile();
  } catch (ex) {
    if (ex.status === 401) { shownFor = null; return; }
    toast(ex.message, true);
  }
  loadSessions();
}

window.addEventListener('tb-auth', () => gate());
gate();
