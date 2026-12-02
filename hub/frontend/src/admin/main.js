// Admin page: one UI for every service; each service provides its own API under /api/admin/** (the gateway restricts it
// to ADMIN). Shows management data only (accounts, sessions, file names / sizes, counts) — never user content.
import '../shared/toolbox.css';
import { readAuth } from '../shared/toolbox.js';
import { api, qs, USERS, QUIZ, FILES } from './api.js';
import './admin.css';

const ROLES = { ADMIN: 'Quản trị', VERIFIED_USER: 'Đã xác minh', USER: 'Chưa xác minh' };
const TABS = { overview: 'overview', users: 'users', sessions: 'sessions', quizzes: 'quizzes', files: 'files' };
const MIN_PASSWORD = 8;

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n ?? 0).toLocaleString('vi-VN');
const DT = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const fullDate = (iso) => (iso ? DT.format(new Date(iso)) : '');

function rel(iso) {
  if (!iso) return '—';
  const d = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(d);
  const t = a < 60 ? 'vài giây' : a < 3600 ? `${Math.round(a / 60)} phút` : a < 86400 ? `${Math.round(a / 3600)} giờ`
    : a < 86400 * 45 ? `${Math.round(a / 86400)} ngày` : null;
  if (!t) return fullDate(iso).split(' ')[0] || fullDate(iso);
  return d < 0 ? `${t} trước` : `còn ${t}`;
}
const when = (iso) => (iso ? `<time datetime="${esc(iso)}" title="${esc(fullDate(iso))}">${esc(rel(iso))}</time>` : '<span class="adm-faint">—</span>');

function bytes(n) {
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(n) / Math.log(1024)));
  return `${(n / 1024 ** i).toLocaleString('vi-VN', { maximumFractionDigits: i ? 1 : 0 })} ${u[i]}`;
}

/* ---------------- toasts + dialogs ---------------- */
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
dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close('cancel'); }); // click outside
dlg.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) dlg.close('cancel'); });

/**
 * Dialog with a form. submit(form) returns a Promise; errors are shown in the dialog, success closes it.
 * Returns Promise<boolean>: true if it was submitted successfully.
 */
function formDialog({ title, body, ok = 'Lưu', danger = false, submit, onOpen }) {
  dlg.innerHTML = `
    <form method="dialog" class="adm-form" novalidate>
      <h2>${esc(title)}</h2>
      <div class="adm-dlg-body">${body}</div>
      <p class="adm-err" role="alert" hidden></p>
      <div class="adm-dlg-actions">
        <button type="button" class="adm-btn ghost" data-close>Huỷ</button>
        <button type="submit" class="adm-btn ${danger ? 'danger' : 'primary'}">${esc(ok)}</button>
      </div>
    </form>`;
  const form = $('form', dlg);
  const err = $('.adm-err', form);
  const btn = $('button[type=submit]', form);
  return new Promise((resolve) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      btn.disabled = true;
      err.hidden = true;
      try {
        await submit?.(form);
        resolve(true); // report right away, do not wait for the close event (it could be a late close of the previous dialog)
        dlg.close('ok');
      } catch (ex) {
        err.textContent = ex.message;
        err.hidden = false;
        btn.disabled = false;
      }
    });
    // Only counts when the dialog still shows this very form (Escape / Cancel / click outside)
    const onClose = () => { if (!form.isConnected || dlg.open) return; dlg.removeEventListener('close', onClose); resolve(false); };
    dlg.addEventListener('close', onClose);
    onOpen?.(form);
    dlg.showModal();
    const first = $('input:not([type=checkbox]), select', form);
    (first || btn).focus();
  });
}

const confirmDialog = (title, text, ok, submit) =>
  formDialog({ title, body: `<p>${text}</p>`, ok, danger: true, submit });

function genPassword() {
  const abc = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(r, (x) => abc[x % abc.length]).join('');
}

const passwordField = (label = 'Mật khẩu') => `
  <label>${label}
    <span class="adm-pw">
      <input name="password" type="text" required minlength="${MIN_PASSWORD}" autocomplete="new-password" spellcheck="false">
      <button type="button" class="adm-btn ghost sm" data-gen>Tạo ngẫu nhiên</button>
    </span>
    <small>Ít nhất ${MIN_PASSWORD} ký tự. Gửi cho người dùng qua kênh riêng.</small>
  </label>`;
const wirePassword = (form) => {
  $('[data-gen]', form)?.addEventListener('click', () => { form.password.value = genPassword(); form.password.select(); });
};

const roleOptions = (sel) => Object.entries(ROLES)
  .map(([v, l]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${l}</option>`).join('');
const roleBadge = (r) => `<span class="adm-role r-${esc(r)}">${esc(ROLES[r] || r)}</span>`;

/* ---------------- pagination ---------------- */
function pager(p, go) {
  const pages = Math.max(1, Math.ceil(p.total / p.size));
  const el = document.createElement('div');
  el.className = 'adm-pager';
  el.innerHTML = `
    <span>${num(p.total)} mục${pages > 1 ? ` · trang ${p.page + 1}/${pages}` : ''}</span>
    <span class="adm-pager-btns">
      <button type="button" class="adm-btn ghost sm" data-p="${p.page - 1}" ${p.page <= 0 ? 'disabled' : ''}>Trước</button>
      <button type="button" class="adm-btn ghost sm" data-p="${p.page + 1}" ${p.page + 1 >= pages ? 'disabled' : ''}>Sau</button>
    </span>`;
  el.addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) go(Number(b.dataset.p)); });
  return el;
}

const loading = () => '<div class="adm-loading">Đang tải…</div>';
const failBox = (ex, again = true) => `
  <div class="adm-fail"><b>${ex.status === 503 || ex.status === 0 ? 'Service đang tắt hoặc không kết nối được.' : 'Không tải được.'}</b>
  <span>${esc(ex.message)}</span>${again ? '<button type="button" class="adm-btn ghost sm" data-retry>Thử lại</button>' : ''}</div>`;

/* ---------------- overview ---------------- */
function statTile(label, value, note = '') {
  return `<div class="adm-stat"><span>${esc(label)}</span><b>${value}</b>${note ? `<small>${note}</small>` : ''}</div>`;
}

async function overview(view) {
  view.innerHTML = `
    <div class="adm-cards">
      <article class="adm-card" data-svc="users" style="--svc: var(--mint)"><h2>Tài khoản <a href="#users">Quản lý</a></h2><div class="adm-card-body">${loading()}</div></article>
      <article class="adm-card" data-svc="quiz" style="--svc: var(--rose)"><h2>Thẻ ôn tập</h2><div class="adm-card-body">${loading()}</div></article>
      <article class="adm-card" data-svc="files" style="--svc: var(--sky)"><h2>Kho file <a href="#files">Xem</a></h2><div class="adm-card-body">${loading()}</div></article>
    </div>`;

  const card = (svc, fn) => {
    const body = $(`[data-svc="${svc}"] .adm-card-body`, view);
    const run = async () => {
      body.innerHTML = loading();
      try { body.innerHTML = await fn(); } catch (ex) {
        if (handleAuthError(ex)) return;
        body.innerHTML = failBox(ex);
        $('[data-retry]', body)?.addEventListener('click', run);
      }
    };
    run();
  };

  card('users', async () => {
    const count = (role) => api(USERS + '/api/admin/users' + qs({ role, size: 1 })).then((r) => r.total);
    const [all, admin, verified, user, sessions] = await Promise.all([
      count(), count('ADMIN'), count('VERIFIED_USER'), count('USER'),
      api(USERS + '/api/admin/sessions' + qs({ size: 1 })).then((r) => r.total),
    ]);
    return `<div class="adm-stats">
      ${statTile('Tài khoản', num(all))}
      ${statTile('Phiên đang hoạt động', num(sessions), '<a href="#sessions">Xem phiên</a>')}
    </div>
    <ul class="adm-split">
      <li>${roleBadge('ADMIN')}<b>${num(admin)}</b></li>
      <li>${roleBadge('VERIFIED_USER')}<b>${num(verified)}</b></li>
      <li>${roleBadge('USER')}<b>${num(user)}</b></li>
    </ul>`;
  });

  card('quiz', async () => {
    const s = await api(QUIZ + '/api/admin/stats');
    return `<div class="adm-stats">
      ${statTile('Bộ câu hỏi', num(s.sets), `${num(s.owners)} người tạo`)}
      ${statTile('Câu hỏi', num(s.questions), `${num(s.flashcards)} thẻ · ${num(s.choiceQuestions)} trắc nghiệm`)}
      ${statTile('Người đang học', num(s.learners), `${num(s.progressEntries)} câu đã trả lời`)}
      ${statTile('Lượt chia sẻ', num(s.shares), `${num(s.openedShares)} đã mở`)}
      ${statTile('Lượt học đã xong', num(s.finishedRounds), 'Lưu khi đặt lại tiến độ')}
    </div>`;
  });

  card('files', async () => {
    const r = await api(FILES + '/api/admin/files' + qs({ size: 100 }));
    const used = r.items.reduce((a, f) => a + (f.size || 0), 0);
    const keep = r.items.filter((f) => f.kind === 'KEEP').length;
    const partial = r.total > r.items.length;
    return `<div class="adm-stats">
      ${statTile('File đang lưu', num(r.total), `${num(keep)} lưu lâu · ${num(r.items.length - keep)} tạm${partial ? ' (100 file mới nhất)' : ''}`)}
      ${statTile('Dung lượng', bytes(used), partial ? 'Của 100 file mới nhất' : 'Trên Cloudflare R2')}
    </div>`;
  });
}

/* ---------------- users ---------------- */
const usersState = { q: '', role: '', page: 0 };

async function users(view) {
  view.innerHTML = `
    <div class="adm-toolbar">
      <input type="search" class="adm-input" name="q" placeholder="Tìm theo email hoặc tên" value="${esc(usersState.q)}" aria-label="Tìm người dùng">
      <select class="adm-input" name="role" aria-label="Lọc theo vai trò"><option value="">Mọi vai trò</option>${roleOptions(usersState.role)}</select>
      <button type="button" class="adm-btn primary" data-act="create">Tạo tài khoản</button>
    </div>
    <div class="adm-list"></div>`;
  const list = $('.adm-list', view);
  let timer;
  $('[name=q]', view).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { usersState.q = e.target.value.trim(); usersState.page = 0; load(); }, 300);
  });
  $('[name=role]', view).addEventListener('change', (e) => { usersState.role = e.target.value; usersState.page = 0; load(); });
  $('[data-act=create]', view).addEventListener('click', () => createUser().then((ok) => ok && load()));

  const me = readAuth()?.user?.id;
  let rows = [];

  async function load() {
    list.innerHTML = loading();
    let r;
    try {
      r = await api(USERS + '/api/admin/users' + qs({ q: usersState.q, role: usersState.role, page: usersState.page, size: 20 }));
    } catch (ex) {
      if (handleAuthError(ex)) return;
      list.innerHTML = failBox(ex);
      $('[data-retry]', list)?.addEventListener('click', load);
      return;
    }
    if (!r.items.length && r.page > 0) { usersState.page = 0; return load(); }
    rows = r.items;
    list.innerHTML = r.items.length ? `
      <table class="adm-table">
        <thead><tr><th>Người dùng</th><th>Vai trò</th><th>Trạng thái</th><th>Đăng nhập gần nhất</th><th class="md-hide">Tạo lúc</th><th class="act"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${r.items.map((u, i) => `
          <tr>
            <td data-label="Người dùng"><div class="adm-who"><b>${esc(u.displayName)}${u.id === me ? ' <span class="adm-chip">bạn</span>' : ''}</b><span>${esc(u.email)}</span></div></td>
            <td data-label="Vai trò">${roleBadge(u.role)}</td>
            <td data-label="Trạng thái">${u.enabled ? '<span class="adm-dot ok">Đang hoạt động</span>' : '<span class="adm-dot bad">Đã khoá</span>'}</td>
            <td data-label="Đăng nhập gần nhất">${when(u.lastLoginAt)}</td>
            <td data-label="Tạo lúc" class="md-hide">${when(u.createdAt)}</td>
            <td class="act"><div class="adm-acts">
              <button type="button" class="adm-btn ghost sm" data-i="${i}" data-act="edit">Sửa</button>
              <button type="button" class="adm-btn ghost sm" data-i="${i}" data-act="password">Mật khẩu</button>
              <button type="button" class="adm-btn ghost sm" data-i="${i}" data-act="sessions">Phiên</button>
              ${u.id === me ? '' : `<button type="button" class="adm-btn ghost sm danger" data-i="${i}" data-act="delete">Xoá</button>`}
            </div></td>
          </tr>`).join('')}
        </tbody>
      </table>` : `<div class="adm-empty">${usersState.q || usersState.role ? 'Không có tài khoản nào khớp.' : 'Chưa có tài khoản nào.'}</div>`;
    list.append(pager(r, (p) => { usersState.page = p; load(); }));
  }

  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const u = rows[Number(b.dataset.i)];
    const act = b.dataset.act;
    let changed = false;
    if (act === 'edit') changed = await editUser(u, u.id === me);
    if (act === 'password') await resetPassword(u);
    if (act === 'sessions') await userSessions(u);
    if (act === 'delete') changed = await deleteUser(u);
    if (changed) load();
  });

  load();
}

function createUser() {
  return formDialog({
    title: 'Tạo tài khoản',
    ok: 'Tạo',
    body: `
      <label>Email<input name="email" type="email" required maxlength="254" autocomplete="off" spellcheck="false"></label>
      <label>Tên hiển thị<input name="displayName" required maxlength="100" autocomplete="off"></label>
      ${passwordField()}
      <label>Vai trò<select name="role">${roleOptions('USER')}</select>
        <small>Đã xác minh: được gửi file lớn và lưu file trên mây. Quản trị: vào được trang này.</small></label>
      <label class="adm-check"><input type="checkbox" name="sendEmail" checked>
        <span>Gửi email chào mừng kèm mật khẩu cho người dùng
          <small>Mật khẩu gửi dạng chữ; người dùng nên đổi sau khi đăng nhập.</small></span></label>`,
    onOpen: wirePassword,
    submit: async (f) => {
      const u = await api(USERS + '/api/admin/users', { method: 'POST',
        body: { email: f.email.value.trim(), displayName: f.displayName.value.trim(), password: f.password.value, role: f.role.value,
          sendEmail: f.sendEmail.checked } });
      const mail = { QUEUED: ' Đã gửi email chào mừng kèm mật khẩu.', DISABLED: ' Chưa gửi email (máy chủ chưa cấu hình gửi mail).', SKIPPED: '' };
      toast(`Đã tạo tài khoản ${u.email}.${mail[u.welcomeEmail] || ''}`);
    },
  });
}

function editUser(u, self) {
  return formDialog({
    title: 'Sửa tài khoản',
    body: `
      <p class="adm-sub">${esc(u.email)}</p>
      <label>Tên hiển thị<input name="displayName" required maxlength="100" value="${esc(u.displayName)}"></label>
      <label>Vai trò<select name="role" ${self ? 'disabled' : ''}>${roleOptions(u.role)}</select>
        ${self ? '<small>Không tự đổi vai trò của chính mình.</small>' : ''}</label>
      <label class="adm-check"><input type="checkbox" name="locked" ${u.enabled ? '' : 'checked'} ${self ? 'disabled' : ''}>
        <span>Khoá tài khoản<small>Người dùng bị đăng xuất khỏi mọi thiết bị và không đăng nhập được nữa.</small></span></label>`,
    submit: async (f) => {
      const body = { displayName: f.displayName.value.trim() };
      if (!self) {
        if (f.role.value !== u.role) body.role = f.role.value;
        if (f.locked.checked === u.enabled) body.enabled = !f.locked.checked;
      }
      await api(`${USERS}/api/admin/users/${u.id}`, { method: 'PATCH', body });
      toast('Đã lưu.');
    },
  });
}

function resetPassword(u) {
  return formDialog({
    title: 'Đặt lại mật khẩu',
    ok: 'Đặt mật khẩu',
    body: `<p class="adm-sub">${esc(u.displayName)} · ${esc(u.email)}</p>${passwordField('Mật khẩu mới')}
      <p class="adm-note">Mọi phiên đăng nhập của người này sẽ bị đăng xuất.</p>`,
    onOpen: wirePassword,
    submit: async (f) => {
      await api(`${USERS}/api/admin/users/${u.id}/password`, { method: 'POST', body: { newPassword: f.password.value } });
      toast('Đã đặt lại mật khẩu.');
    },
  });
}

function deleteUser(u) {
  return confirmDialog('Xoá tài khoản?',
    `Xoá <b>${esc(u.email)}</b> và đăng xuất người này khỏi mọi thiết bị. Không hoàn tác được.<br>
     Bộ thẻ và file đã lưu của người này ở các công cụ không bị xoá theo.`,
    'Xoá tài khoản',
    async () => { await api(`${USERS}/api/admin/users/${u.id}`, { method: 'DELETE' }); toast(`Đã xoá ${u.email}.`); });
}

async function userSessions(u) {
  dlg.innerHTML = `
    <div class="adm-form">
      <h2>Phiên đăng nhập</h2>
      <p class="adm-sub">${esc(u.displayName)} · ${esc(u.email)}</p>
      <div class="adm-dlg-body" data-list>${loading()}</div>
      <div class="adm-dlg-actions">
        <button type="button" class="adm-btn ghost danger" data-all hidden>Đăng xuất mọi thiết bị</button>
        <button type="button" class="adm-btn ghost" data-close>Đóng</button>
      </div>
    </div>`;
  dlg.showModal();
  const box = $('[data-list]', dlg);
  const all = $('[data-all]', dlg);
  const load = async () => {
    try {
      const list = await api(`${USERS}/api/admin/users/${u.id}/sessions`);
      all.hidden = !list.length;
      box.innerHTML = list.length ? `<ul class="adm-sessions">${list.map((s) => `
        <li><div><b>${esc(s.deviceName || 'Thiết bị không rõ')}${s.current ? ' <span class="adm-chip">phiên này</span>' : ''}</b>
          <span>${esc(s.ip || '')} · dùng ${esc(rel(s.lastUsedAt))}</span></div>
          <button type="button" class="adm-btn ghost sm danger" data-id="${esc(s.id)}">Đăng xuất</button></li>`).join('')}</ul>`
        : '<div class="adm-empty">Không có phiên nào đang hoạt động.</div>';
    } catch (ex) {
      box.innerHTML = failBox(ex, false);
    }
  };
  box.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-id]');
    if (!b) return;
    b.disabled = true;
    try { await api(`${USERS}/api/admin/sessions/${b.dataset.id}`, { method: 'DELETE' }); toast('Đã đăng xuất phiên.'); load(); }
    catch (ex) { toast(ex.message, true); b.disabled = false; }
  });
  all.addEventListener('click', async () => {
    all.disabled = true;
    try { await api(`${USERS}/api/admin/users/${u.id}/sessions`, { method: 'DELETE' }); toast('Đã đăng xuất mọi thiết bị.'); load(); }
    catch (ex) { toast(ex.message, true); }
    all.disabled = false;
  });
  load();
}

/* ---------------- sign-in sessions ---------------- */
const sessionsState = { page: 0 };

async function sessions(view) {
  view.innerHTML = '<div class="adm-list"></div>';
  const list = $('.adm-list', view);
  let rows = [];
  async function load() {
    list.innerHTML = loading();
    let r;
    try { r = await api(USERS + '/api/admin/sessions' + qs({ page: sessionsState.page, size: 50 })); } catch (ex) {
      if (handleAuthError(ex)) return;
      list.innerHTML = failBox(ex);
      $('[data-retry]', list)?.addEventListener('click', load);
      return;
    }
    if (!r.items.length && r.page > 0) { sessionsState.page = 0; return load(); }
    rows = r.items;
    list.innerHTML = r.items.length ? `
      <table class="adm-table">
        <thead><tr><th>Người dùng</th><th>Thiết bị</th><th>IP</th><th>Dùng gần nhất</th><th class="md-hide">Đăng nhập lúc</th><th>Hết hạn</th><th class="act"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${r.items.map((s, i) => `
          <tr>
            <td data-label="Người dùng">${esc(s.userEmail)}</td>
            <td data-label="Thiết bị"><span title="${esc(s.userAgent || '')}">${esc(s.deviceName || 'Không rõ')}</span>${s.current ? ' <span class="adm-chip">phiên này</span>' : ''}</td>
            <td data-label="IP" class="mono">${esc(s.ip || '—')}</td>
            <td data-label="Dùng gần nhất">${when(s.lastUsedAt)}</td>
            <td data-label="Đăng nhập lúc" class="md-hide">${when(s.createdAt)}</td>
            <td data-label="Hết hạn">${when(s.expiresAt)}</td>
            <td class="act"><div class="adm-acts"><button type="button" class="adm-btn ghost sm danger" data-i="${i}">Đăng xuất</button></div></td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<div class="adm-empty">Không có phiên nào đang hoạt động.</div>';
    list.append(pager(r, (p) => { sessionsState.page = p; load(); }));
  }
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const s = rows[Number(b.dataset.i)];
    const ok = await confirmDialog('Đăng xuất phiên này?',
      s.current
        ? 'Đây là phiên bạn đang dùng: bạn sẽ bị đăng xuất khi access token hiện tại hết hạn (tối đa 15 phút).'
        : `<b>${esc(s.userEmail)}</b> trên ${esc(s.deviceName || 'thiết bị không rõ')} sẽ phải đăng nhập lại sau tối đa 15 phút.`,
      'Đăng xuất',
      async () => { await api(`${USERS}/api/admin/sessions/${s.id}`, { method: 'DELETE' }); toast('Đã đăng xuất phiên.'); });
    if (ok) load();
  });
  load();
}

/* ---------------- kho file ---------------- */
const filesState = { page: 0 };
const KIND = { TEMP: 'Tạm', KEEP: 'Lưu lâu' };

async function files(view) {
  view.innerHTML = `<p class="adm-note">Chỉ thấy tên, dung lượng và chủ file. Trang quản trị không có link tải file của người khác.</p><div class="adm-list"></div>`;
  const list = $('.adm-list', view);
  let rows = [];
  async function load() {
    list.innerHTML = loading();
    let r;
    try { r = await api(FILES + '/api/admin/files' + qs({ page: filesState.page, size: 50 })); } catch (ex) {
      if (handleAuthError(ex)) return;
      list.innerHTML = failBox(ex);
      $('[data-retry]', list)?.addEventListener('click', load);
      return;
    }
    if (!r.items.length && r.page > 0) { filesState.page = 0; return load(); }
    rows = r.items;
    list.innerHTML = r.items.length ? `
      <table class="adm-table">
        <thead><tr><th>File</th><th>Chủ file</th><th>Dung lượng</th><th>Loại</th><th>Lượt tải</th><th class="md-hide">Tải lên</th><th>Hết hạn</th><th class="act"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${r.items.map((f, i) => `
          <tr>
            <td data-label="File"><span class="adm-file" title="${esc(f.name)}">${esc(f.name)}</span>${f.status === 'UPLOADING' ? ' <span class="adm-chip">đang tải lên</span>' : ''}</td>
            <td data-label="Chủ file">${esc(f.ownerEmail || f.ownerId)}</td>
            <td data-label="Dung lượng" class="num">${bytes(f.size)}</td>
            <td data-label="Loại">${esc(KIND[f.kind] || f.kind)}</td>
            <td data-label="Lượt tải" class="num">${num(f.downloadCount)}</td>
            <td data-label="Tải lên" class="md-hide">${when(f.createdAt)}</td>
            <td data-label="Hết hạn">${when(f.expiresAt)}</td>
            <td class="act"><div class="adm-acts"><button type="button" class="adm-btn ghost sm danger" data-i="${i}">Xoá</button></div></td>
          </tr>`).join('')}
        </tbody>
      </table>` : '<div class="adm-empty">Kho đang trống.</div>';
    list.append(pager(r, (p) => { filesState.page = p; load(); }));
  }
  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    const f = rows[Number(b.dataset.i)];
    const ok = await confirmDialog('Xoá file?',
      `Xoá <b>${esc(f.name)}</b> (${bytes(f.size)}) của ${esc(f.ownerEmail || 'người dùng')} khỏi kho. Link chia sẻ ngừng hoạt động ngay. Không hoàn tác được.`,
      'Xoá file',
      async () => { await api(`${FILES}/api/admin/files/${f.id}`, { method: 'DELETE' }); toast('Đã xoá file.'); });
    if (ok) load();
  });
  load();
}

/* ---------------- question sets (study-quiz), read-only ---------------- */
const quizState = { page: 0, q: '' };
const SET_KIND = { QUIZ: 'Quiz', FLASHCARD: 'Flashcard' };

async function quizzes(view) {
  view.innerHTML = `
    <p class="adm-note">Xem mọi bộ câu hỏi của người dùng (chỉ xem). Quản trị viên không sửa hay xoá được bộ của người khác; tiến độ học của từng người không hiện ở đây.</p>
    <div class="adm-toolbar">
      <input type="search" class="adm-input" name="q" placeholder="Tìm theo tên bộ hoặc email chủ bộ" value="${esc(quizState.q)}" aria-label="Tìm bộ câu hỏi">
    </div>
    <div class="adm-list"></div>`;
  const list = $('.adm-list', view);
  let rows = [];
  let timer;
  $('[name=q]', view).addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { quizState.q = e.target.value.trim(); quizState.page = 0; load(); }, 300);
  });

  async function load() {
    list.innerHTML = loading();
    let r;
    try { r = await api(QUIZ + '/api/admin/sets' + qs({ q: quizState.q, page: quizState.page, size: 50 })); } catch (ex) {
      if (handleAuthError(ex)) return;
      list.innerHTML = failBox(ex);
      $('[data-retry]', list)?.addEventListener('click', load);
      return;
    }
    if (!r.items.length && r.page > 0) { quizState.page = 0; return load(); }
    rows = r.items;
    list.innerHTML = r.items.length ? `
      <table class="adm-table">
        <thead><tr><th>Bộ</th><th>Chủ bộ</th><th>Loại</th><th>Số câu</th><th class="md-hide">Chia sẻ</th><th class="md-hide">Tạo</th><th>Sửa gần nhất</th><th class="act"><span class="sr">Thao tác</span></th></tr></thead>
        <tbody>${r.items.map((s, i) => `
          <tr>
            <td data-label="Bộ"><span class="adm-file" title="${esc(s.name)}">${esc(s.name)}</span></td>
            <td data-label="Chủ bộ">${esc(s.ownerEmail || s.ownerId)}</td>
            <td data-label="Loại">${esc(SET_KIND[s.kind] || s.kind)}</td>
            <td data-label="Số câu" class="num">${num(s.questionCount)}</td>
            <td data-label="Chia sẻ" class="num md-hide">${num(s.shareCount)}</td>
            <td data-label="Tạo" class="md-hide">${when(s.createdAt)}</td>
            <td data-label="Sửa gần nhất">${when(s.updatedAt)}</td>
            <td class="act"><div class="adm-acts"><button type="button" class="adm-btn ghost sm" data-i="${i}">Xem</button></div></td>
          </tr>`).join('')}
        </tbody>
      </table>` : `<div class="adm-empty">${quizState.q ? 'Không có bộ nào khớp.' : 'Chưa có bộ câu hỏi nào.'}</div>`;
    list.append(pager(r, (p) => { quizState.page = p; load(); }));
  }
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-i]');
    if (b) showSet(rows[Number(b.dataset.i)]);
  });
  load();
}

/** Read-only view of one set: its questions with the right answers, explanation and theory. */
async function showSet(s) {
  dlg.innerHTML = `
    <div class="adm-form adm-set">
      <h2>${esc(s.name)}</h2>
      <p class="adm-note">${esc(SET_KIND[s.kind] || s.kind)} · ${num(s.questionCount)} câu · chủ bộ ${esc(s.ownerEmail || s.ownerId)} · sửa ${esc(rel(s.updatedAt))} · <b>chỉ xem</b></p>
      <div class="adm-dlg-body adm-set-body">${loading()}</div>
      <div class="adm-dlg-actions"><button type="button" class="adm-btn ghost" data-close>Đóng</button></div>
    </div>`;
  dlg.showModal();
  const body = $('.adm-set-body', dlg);
  try {
    const d = await api(`${QUIZ}/api/admin/sets/${s.id}`);
    body.innerHTML = d.questions.length ? `<ol class="adm-qs">${d.questions.map((q) => {
      const answer = q.type === 'CHOICE'
        ? `<ul class="adm-opts">${q.options.map((o) => `<li class="${q.correct.includes(o.id) ? 'ok' : ''}">${q.correct.includes(o.id) ? '✓ ' : ''}${esc(o.text)}</li>`).join('')}</ul>`
        : `<p class="adm-ans"><b>Đáp án:</b> ${esc(q.answer)}</p>`;
      const extra = (q.explain ? `<p class="adm-extra"><b>Giải thích:</b> ${esc(q.explain)}</p>` : '')
        + (q.theory ? `<details class="adm-extra"><summary>Lý thuyết</summary><p>${esc(q.theory)}</p></details>` : '');
      return `<li><p class="adm-q">${esc(q.prompt)}${q.multi ? ' <span class="adm-chip">nhiều đáp án</span>' : ''}</p>${answer}${extra}</li>`;
    }).join('')}</ol>` : '<div class="adm-empty">Bộ này chưa có câu nào.</div>';
  } catch (ex) {
    if (handleAuthError(ex)) return;
    body.innerHTML = `<p class="adm-err">${esc(ex.message)}</p>`;
  }
}

/* ---------------- navigation + permission check ---------------- */
const VIEWS = { overview, users, sessions, quizzes, files };
let shownFor = null; // "id:role" currently shown, avoids re-rendering when only the token was refreshed

/** 401/403 from an API: session expired or role just downgraded -> show the gate again. */
function handleAuthError(ex) {
  if (ex.status !== 401 && ex.status !== 403) return false;
  if (ex.status === 403) gate(true);
  else gate();
  return true;
}

function route() {
  const key = TABS[location.hash.slice(1)] || 'overview';
  document.querySelectorAll('.adm-tabs [data-tab]').forEach((a) => {
    a.setAttribute('aria-selected', String(a.dataset.tab === key));
  });
  VIEWS[key]($('#view'));
}

function gate(denied = false) {
  const user = readAuth()?.user;
  const g = $('#gate');
  const app = $('#app');
  const id = user ? `${user.id}:${user.role}` : null;
  if (!user || user.role !== 'ADMIN' || denied) {
    shownFor = null;
    app.hidden = true;
    g.hidden = false;
    if (dlg.open) dlg.close('cancel');
    g.innerHTML = !user
      ? '<h2>Cần đăng nhập</h2><p>Đăng nhập bằng tài khoản quản trị ở góc trên bên phải.</p>'
      : `<h2>Không có quyền</h2><p>Tài khoản <b>${esc(user.email)}</b> không phải quản trị viên${denied ? ' (hoặc vừa bị đổi quyền — đăng nhập lại)' : ''}.</p><a class="adm-btn ghost" href="../">Về trang chủ</a>`;
    return;
  }
  if (shownFor === id) return;
  shownFor = id;
  g.hidden = true;
  app.hidden = false;
  route();
}

window.addEventListener('hashchange', () => { if (shownFor) route(); });
window.addEventListener('tb-auth', () => gate());
gate();
