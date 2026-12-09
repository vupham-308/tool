// "My account" page: profile (display name), password change and signed-in devices of the current user.
// Calls user-service /api/me through the gateway with the shared sign-in (../shared/auth.js).
import '../shared/toolbox.css';
import { readAuth } from '../shared/toolbox.js';
import { updateUser } from '../shared/auth.js';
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
    ${me.role === 'ADMIN' ? `<div><dt>Vai trò</dt><dd><span class="adm-role r-ADMIN">${esc(ROLES.ADMIN)}</span></dd></div>` : ''}
    <div><dt>Tạo tài khoản</dt><dd>${esc(fullDate(me.createdAt))}</dd></div>
    <div><dt>Đăng nhập gần nhất</dt><dd>${esc(fullDate(me.lastLoginAt))}</dd></div>`;
  $('#profile').displayName.value = me.displayName;
  $('#password').username.value = me.email;   // lets password managers attach the new password to the right account
}

/** Keeps the top bar (and every open tab) in sync with the new name. */
function updateStoredName(displayName) {
  updateUser({ displayName });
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

/* ---------------- password (with an e-mailed code when the server asks for one) ---------------- */
const pwForm = $('#password');
const otpBox = $('#otpBox');
let otp = null;   // { requestId, expiresAt (ms), resendAt (ms), timer }

/** Server messages (English) -> Vietnamese for the code step. */
function otpMessage(ex) {
  const m = ex.message || '';
  const left = /(\d+) attempts? left/.exec(m);
  if (left) return `Mã không đúng. Còn ${left[1]} lần thử.`;
  if (/Too many wrong codes/.test(m)) return 'Nhập sai quá nhiều lần. Bấm “Gửi lại mã” để nhận mã mới.';
  if (/expired/.test(m)) return 'Mã đã hết hạn. Bấm “Gửi lại mã” để nhận mã mới.';
  const wait = /Wait (\d+) seconds/.exec(m);
  if (wait) return `Vui lòng đợi ${wait[1]} giây rồi xin mã mới.`;
  if (/Too many codes/.test(m)) return 'Bạn đã xin quá nhiều mã trong 1 giờ. Thử lại sau.';
  if (/6-digit/.test(m)) return 'Nhập đủ 6 số trong email.';
  if (ex.status === 503) return 'Chưa gửi / kiểm tra được mã lúc này. Thử lại sau ít phút.';
  return m;
}

function lockPasswordFields(locked) {
  for (const n of ['current', 'next', 'again']) pwForm[n].readOnly = locked;
  $('button[type=submit]', pwForm).hidden = locked;
}

function closeOtp() {
  clearInterval(otp?.timer);
  otp = null;
  otpBox.hidden = true;
  formError(otpBox, '');
  otpBox.querySelector('[name=code]').value = '';
  lockPasswordFields(false);
}

function tickOtp() {
  if (!otp) return;
  const now = Date.now();
  const left = Math.max(0, Math.round((otp.expiresAt - now) / 1000));
  const wait = Math.max(0, Math.round((otp.resendAt - now) / 1000));
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('.acc-otp-timer', otpBox).textContent = left > 0 ? `Mã hết hạn sau ${mmss}` : 'Mã đã hết hạn.';
  $('.acc-otp-timer', otpBox).classList.toggle('bad', left <= 0);
  $('[data-otp=confirm]', otpBox).disabled = left <= 0;
  const resend = $('[data-otp=resend]', otpBox);
  resend.disabled = wait > 0;
  resend.textContent = wait > 0 ? `Gửi lại mã (${wait}s)` : 'Gửi lại mã';
}

/** Step 1 (also "Gửi lại mã"): checks the passwords, the server e-mails a code (or changes the password at once). */
async function requestPasswordChange() {
  const current = pwForm.current.value;
  const next = pwForm.next.value;
  const r = await api(ME + '/password', { method: 'POST', body: { currentPassword: current, newPassword: next } });
  if (!r || !r.otpRequired) { passwordChanged(); return; }   // no e-mail configured: changed already (204)
  clearInterval(otp?.timer);
  otp = {
    requestId: r.requestId,
    expiresAt: new Date(r.expiresAt).getTime(),
    resendAt: Date.now() + (r.resendAfterSeconds || 60) * 1000,
  };
  otp.timer = setInterval(tickOtp, 1000);
  $('.acc-otp-info', otpBox).innerHTML = `Đã gửi mã 6 số tới <b>${esc(r.maskedEmail)}</b>. Nhập mã để hoàn tất đổi mật khẩu.`;
  formError(otpBox, '');
  lockPasswordFields(true);
  otpBox.hidden = false;
  tickOtp();
  const input = otpBox.querySelector('[name=code]');
  input.value = '';
  input.focus();
}

function passwordChanged() {
  closeOtp();
  pwForm.reset();
  pwForm.username.value = readAuth()?.user?.email || '';
  toast('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.');
  // The current access token is no longer valid: the next call refreshes it automatically (api.js retries on 401)
  loadSessions();
}

pwForm.addEventListener('submit', async (e) => {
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
    await requestPasswordChange();
  } catch (ex) {
    formError(form, otpMessage(ex));
  } finally {
    btn.disabled = false;
  }
});

async function confirmCode() {
  if (!otp) return;
  const input = otpBox.querySelector('[name=code]');
  const code = input.value.replace(/\D/g, '');
  if (code.length !== 6) { formError(otpBox, 'Nhập đủ 6 số trong email.'); input.focus(); return; }
  const btn = $('[data-otp=confirm]', otpBox);
  btn.disabled = true;
  formError(otpBox, '');
  try {
    await api(ME + '/password/confirm', { method: 'POST', body: { requestId: otp.requestId, code } });
    passwordChanged();
  } catch (ex) {
    formError(otpBox, otpMessage(ex));
    if (ex.status === 410) { otp.expiresAt = Date.now(); otp.resendAt = Math.min(otp.resendAt, Date.now()); }
    input.select();
  } finally {
    btn.disabled = false;
    tickOtp();
  }
}

otpBox.addEventListener('click', async (e) => {
  const act = e.target.closest('[data-otp]')?.dataset.otp;
  if (act === 'cancel') closeOtp();
  else if (act === 'confirm') confirmCode();
  else if (act === 'resend') {
    const b = e.target.closest('button');
    b.disabled = true;
    try {
      await requestPasswordChange();
      toast('Đã gửi mã mới. Mã cũ không còn dùng được.');
    } catch (ex) {
      formError(otpBox, otpMessage(ex));
    } finally {
      tickOtp();
    }
  }
});
otpBox.querySelector('[name=code]').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); confirmCode(); }
});
otpBox.querySelector('[name=code]').addEventListener('input', (e) => {
  const v = e.target.value.replace(/\D/g, '').slice(0, 6);
  if (v !== e.target.value) e.target.value = v;
  if (v.length === 6) confirmCode();   // pasted / auto-filled code: confirm at once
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
