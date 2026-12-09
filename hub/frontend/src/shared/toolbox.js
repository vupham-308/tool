// Toolbox: shared parts for the home page, the admin page and every tool (all in the hub/frontend build).
// Imports no packages, only defines 2 HTML elements:
//   <tb-topbar current="cards|send|pdftools" home="/" auth-url="/user-service">
//   <tb-art name="cards|send|tools">   illustration of each tool
// Sign-in: src/shared/auth.js (refresh token in an HttpOnly cookie, access token in localStorage['tb-auth']).
// Every sign-in state change: window fires the 'tb-auth' event.
import { login as authLogin, logout as authLogout, readAuth, setAuthBase } from './auth.js';

export { readAuth };

const ROLE = { ADMIN: 'Quản trị', VERIFIED_USER: 'Đã xác minh', USER: 'Chưa xác minh' };

export const TOOLS = [
  { id: 'cards', path: 'study-quiz/', name: 'Thẻ ôn tập' },
  { id: 'send', path: 'file-transfer/', name: 'Chuyển file' },
  { id: 'pdftools', path: 'pdf-tools/', name: 'Edit file' },
  { id: 'qr', path: 'qr/', name: 'Tạo QR' },
  { id: 'dev', path: 'dev-tools/', name: 'Dev tool' },
  { id: 'jp', path: 'japanese/', name: 'Tiếng Nhật' },
];

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function deviceName(ua = navigator.userAgent || '') {
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux|CrOS/.test(ua) ? 'Linux' : 'Thiết bị';
  const br = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\/|FxiOS/.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  return (br ? `${os} · ${br}` : os) + ' · Hộp đồ nghề';
}

/* ---------------- illustrations ---------------- */
const ART = {
  cards: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <g transform="rotate(9 92 46)">
      <rect x="46" y="14" width="92" height="62" rx="7" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
      <path d="M58 34h50M58 46h62M58 58h40" stroke="var(--line)" stroke-width="3" stroke-linecap="round" opacity=".25"/>
    </g>
    <g transform="rotate(-7 68 70)">
      <rect x="22" y="38" width="92" height="64" rx="7" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
      <path d="M58 61q0-11 11-11t11 10q0 7-8 10q-3 1-3 6v2" fill="none" stroke="var(--line)" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="69" cy="88" r="3.2" fill="var(--line)"/>
    </g>
    <path d="M126 92q14-4 16-20M136 74l6-3l3 7" fill="none" stroke="var(--pen)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  send: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <rect x="10" y="36" width="70" height="46" rx="5" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <path d="M4 88h82l-6 8h-70z" fill="var(--paper)" stroke="var(--line)" stroke-width="3" stroke-linejoin="round"/>
    <path d="M22 50h30M22 60h44M22 70h22" stroke="var(--line)" stroke-width="2.6" stroke-linecap="round" opacity=".3"/>
    <rect x="114" y="34" width="36" height="64" rx="7" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <path d="M127 41h10" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
    <rect x="121" y="58" width="22" height="22" rx="3" fill="none" stroke="var(--line)" stroke-width="2.4" opacity=".45"/>
    <path d="M50 30q34-34 78-2" fill="none" stroke="var(--line)" stroke-width="2.6" stroke-dasharray="3 7" stroke-linecap="round"/>
    <g transform="rotate(-10 89 18)">
      <path d="M80 6h13l6 6v18h-19z" fill="var(--pen)" stroke="var(--line)" stroke-width="2.6" stroke-linejoin="round"/>
      <path d="M93 6v6h6" fill="none" stroke="var(--line)" stroke-width="2.6" stroke-linejoin="round"/>
    </g></svg>`,
  tools: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <g transform="rotate(-8 52 60)">
      <rect x="20" y="20" width="62" height="80" rx="4" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
      <path d="M30 36h36M30 46h42M30 56h30M30 66h40" stroke="var(--line)" stroke-width="3" stroke-linecap="round" opacity=".25"/>
    </g>
    <rect x="66" y="12" width="62" height="80" rx="4" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <path d="M100 12v16h16" fill="none" stroke="var(--line)" stroke-width="2.6" stroke-linejoin="round" opacity=".35"/>
    <rect x="74" y="54" width="34" height="16" rx="4" fill="var(--pen)" stroke="var(--line)" stroke-width="2.6"/>
    <text x="91" y="66" text-anchor="middle" font-family="system-ui,sans-serif" font-size="11" font-weight="800" fill="#fff">PDF</text>
    <path d="M76 30h20M76 40h40" stroke="var(--line)" stroke-width="3" stroke-linecap="round" opacity=".25"/>
    <g transform="rotate(-38 132 84)">
      <circle cx="122" cy="84" r="9" fill="none" stroke="var(--line)" stroke-width="3"/>
      <circle cx="142" cy="84" r="9" fill="none" stroke="var(--line)" stroke-width="3"/>
      <path d="M128 78l22-30M136 78l-22-30" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
    </g></svg>`,
  qr: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <rect x="34" y="10" width="92" height="92" rx="8" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <g fill="var(--line)">
      <path fill-rule="evenodd" d="M44 20h24v24H44zM49 25v14h14V25zM92 20h24v24H92zM97 25v14h14V25zM44 68h24v24H44zM49 73v14h14V73z"/>
      <rect x="53" y="29" width="6" height="6"/><rect x="101" y="29" width="6" height="6"/><rect x="53" y="77" width="6" height="6"/>
      <rect x="74" y="20" width="6" height="6"/><rect x="80" y="32" width="6" height="6"/><rect x="74" y="44" width="12" height="6"/>
      <rect x="44" y="50" width="6" height="6"/><rect x="56" y="56" width="12" height="6"/><rect x="92" y="50" width="12" height="6"/>
      <rect x="110" y="56" width="6" height="6"/><rect x="74" y="62" width="6" height="12"/><rect x="86" y="74" width="12" height="6"/>
      <rect x="104" y="68" width="12" height="6"/><rect x="80" y="86" width="6" height="6"/><rect x="98" y="86" width="18" height="6"/><rect x="110" y="80" width="6" height="6"/>
    </g>
    <path d="M18 58h124" stroke="var(--pen)" stroke-width="3" stroke-linecap="round" opacity=".9"/>
    <path d="M16 30v-14h14M144 30v-14h-14M16 82v14h14M144 82v14h-14" fill="none" stroke="var(--line)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  code: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <rect x="16" y="14" width="112" height="80" rx="8" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <path d="M16 30h112" stroke="var(--line)" stroke-width="3"/>
    <circle cx="27" cy="22" r="2.6" fill="var(--pen)"/><circle cx="36" cy="22" r="2.6" fill="var(--pencil)"/><circle cx="45" cy="22" r="2.6" fill="var(--line)" opacity=".35"/>
    <path d="M40 48l-10 12l10 12M66 48l10 12l-10 12" fill="none" stroke="var(--line)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M58 44l-10 32" stroke="var(--pen)" stroke-width="4" stroke-linecap="round"/>
    <path d="M86 52h28M86 62h20M86 72h24" stroke="var(--line)" stroke-width="3" stroke-linecap="round" opacity=".25"/>
    <g transform="rotate(-24 128 86)">
      <circle cx="120" cy="86" r="11" fill="var(--pencil)" stroke="var(--line)" stroke-width="3"/>
      <circle cx="120" cy="86" r="3.5" fill="var(--paper)" stroke="var(--line)" stroke-width="2.2"/>
      <path d="M131 86h22M146 86v7M152 86v5" fill="none" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
    </g></svg>`,
  jp: `<svg viewBox="0 0 160 116" aria-hidden="true">
    <rect x="18" y="16" width="86" height="64" rx="7" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <circle cx="61" cy="48" r="15" fill="var(--pen)" stroke="var(--line)" stroke-width="2.6"/>
    <path d="M34 92q8-4 16 0t16 0" fill="none" stroke="var(--line)" stroke-width="3" stroke-linecap="round" opacity=".3"/>
    <path d="M118 38a14 14 0 0 1 28 0v18a14 14 0 0 1-28 0z" fill="var(--paper)" stroke="var(--line)" stroke-width="3"/>
    <path d="M110 54q0 24 22 24t22-24M132 78v14M120 94h24" fill="none" stroke="var(--line)" stroke-width="3" stroke-linecap="round"/>
    <path d="M86 92q10-10 20 0M80 102q16-16 32 0" fill="none" stroke="var(--pencil)" stroke-width="3" stroke-linecap="round"/></svg>`,
};

const BOX = `<svg class="tb-box" viewBox="0 0 32 32" aria-hidden="true">
  <path d="M11 9V6.5A1.5 1.5 0 0 1 12.5 5h7A1.5 1.5 0 0 1 21 6.5V9" fill="none" stroke="currentColor" stroke-width="2.4"/>
  <rect x="3.5" y="9" width="25" height="18" rx="3.5" fill="#F7D58B" stroke="currentColor" stroke-width="2.4"/>
  <path d="M3.5 16h25" stroke="#1A1F35" stroke-width="2.2"/>
  <rect x="13" y="13.5" width="6" height="5" rx="1.2" fill="#fff" stroke="#1A1F35" stroke-width="1.8"/></svg>`;

const CHECK = `<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="currentColor"/><path d="M4.6 8.2l2.2 2.2l4.6-4.8" fill="none" stroke="#1A1F35" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const CHEV = `<svg class="tb-chev" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4l4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

const SUN = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>`;
const MOON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>`;

/* ---------------- light / dark ---------------- */
// The page's <head> script already set html[data-theme] before the first paint (no flash); this keeps it in sync.
const THEME_KEY = 'tb-theme';
const THEME_BG = { dark: '#1A1F35', light: '#F4F5F9' };

export function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}

function applyTheme(t) {
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_BG[t]);
  window.dispatchEvent(new CustomEvent('tb-theme', { detail: { theme: t } }));
}

/** Saves the choice for every page of the site and applies it. */
export function setTheme(t) {
  try { localStorage.setItem(THEME_KEY, t); } catch { /* storage blocked: this page only */ }
  applyTheme(t);
}

if (typeof window !== 'undefined') {
  const saved = () => { try { return localStorage.getItem(THEME_KEY); } catch { return null; } };
  applyTheme(currentTheme());
  // No saved choice: follow the system setting when it changes
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', (e) => {
    if (!saved()) applyTheme(e.matches ? 'light' : 'dark');
  });
  // Another tab switched
  window.addEventListener('storage', (e) => {
    if (e.key === THEME_KEY && (e.newValue === 'light' || e.newValue === 'dark')) applyTheme(e.newValue);
  });
}

class TbArt extends HTMLElement {
  static observedAttributes = ['name'];
  connectedCallback() { this.innerHTML = ART[this.getAttribute('name')] || ''; }
  attributeChangedCallback() { if (this.isConnected) this.connectedCallback(); }
}

/* ---------------- top bar ---------------- */
class TbTopbar extends HTMLElement {
  static observedAttributes = ['current', 'home', 'auth-url'];

  connectedCallback() {
    this.open = null; // 'menu' | 'login' | null
    this.error = '';
    this.busy = false;
    this.email = '';
    this.onAuth = () => this.render();
    this.onTheme = () => this.render();
    this.onDocClick = (e) => { if (this.open && !this.contains(e.target)) this.setOpen(null); };
    this.onKey = (e) => {
      if (e.key === 'Escape' && this.open) {
        this.setOpen(null);
        this.querySelector('[data-act="toggle"]')?.focus();
      }
    };
    this.onClick = this.onClick.bind(this);
    this.onSubmit = this.onSubmit.bind(this);
    window.addEventListener('tb-auth', this.onAuth);
    window.addEventListener('tb-theme', this.onTheme);
    document.addEventListener('click', this.onDocClick);
    document.addEventListener('keydown', this.onKey);
    this.addEventListener('click', this.onClick);
    this.addEventListener('submit', this.onSubmit);
    this.render();
  }

  disconnectedCallback() {
    window.removeEventListener('tb-auth', this.onAuth);
    window.removeEventListener('tb-theme', this.onTheme);
    document.removeEventListener('click', this.onDocClick);
    document.removeEventListener('keydown', this.onKey);
    this.removeEventListener('click', this.onClick);
    this.removeEventListener('submit', this.onSubmit);
  }

  attributeChangedCallback() { if (this.isConnected) this.render(); }

  setOpen(which) {
    const email = this.querySelector('input[name=email]');
    if (email) this.email = email.value;
    this.open = which;
    if (!which) this.error = '';
    this.render();
    if (which === 'login') this.querySelector(this.email ? 'input[name=password]' : 'input[name=email]')?.focus();
  }

  onClick(e) {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'toggle') { e.stopPropagation(); this.setOpen(this.open ? null : (readAuth()?.user ? 'menu' : 'login')); }
    if (act === 'logout') this.logout();
    if (act === 'theme') {
      setTheme(currentTheme() === 'light' ? 'dark' : 'light');
      this.querySelector('[data-act="theme"]')?.focus();
    }
  }

  async onSubmit(e) {
    e.preventDefault();
    const f = e.target;
    this.email = f.email.value.trim();
    this.busy = true;
    this.error = '';
    this.render();
    try {
      setAuthBase(this.authUrl);
      const password = f.password.value;
      // Close the box before the 'tb-auth' event re-renders the bar as signed in
      await authLogin(this.email, password, deviceName()).then(() => { this.busy = false; this.open = null; this.render(); });
    } catch (err) {
      this.busy = false;
      this.error = err instanceof TypeError ? 'Không kết nối được máy chủ đăng nhập. Thử lại sau ít phút.' : err.message;
      this.render();
      this.querySelector('input[name=password]')?.focus();
    }
  }

  logout() {
    this.open = null;
    setAuthBase(this.authUrl);
    authLogout();
  }

  get authUrl() { return (this.getAttribute('auth-url') || '').replace(/\/+$/, ''); }

  render() {
    const home = this.getAttribute('home') || '/';
    const base = home.endsWith('/') ? home : home + '/';
    const current = this.getAttribute('current');
    const user = readAuth()?.user || null;

    const nav = TOOLS.map((t) => `<a class="tb-tool" data-tool="${t.id}" href="${base + t.path}"${t.id === current ? ' aria-current="page"' : ''}>${t.name}</a>`).join('');

    const light = currentTheme() === 'light';
    const themeLabel = light ? 'Chuyển sang giao diện tối' : 'Chuyển sang giao diện sáng';
    const themeBtn = `<button class="tb-theme" type="button" data-act="theme" aria-label="${themeLabel}" title="${themeLabel}">${light ? MOON : SUN}</button>`;

    let account = '';
    if (this.hasAttribute('auth-url')) {
      if (user) {
        const name = user.displayName || user.email;
        // Verified or not is not shown to the user: only "Quản trị" for admins, otherwise the email under the name
        const admin = user.role === 'ADMIN';
        const sub = admin ? CHECK + esc(ROLE.ADMIN) : user.displayName && user.email !== user.displayName ? esc(user.email) : '';
        account = `
          <button class="tb-acct-btn" type="button" data-act="toggle" aria-haspopup="true" aria-expanded="${this.open === 'menu'}">
            <span class="tb-avatar" aria-hidden="true">${esc(name.trim().charAt(0).toUpperCase())}</span>
            <span class="tb-acct-name"><b>${esc(name)}</b>${sub ? `<small class="${admin ? 'ok' : ''}">${sub}</small>` : ''}</span>
            ${CHEV}
          </button>
          <div class="tb-pop tb-menu" ${this.open === 'menu' ? '' : 'hidden'}>
            <div class="tb-who">${esc(user.email)}</div>
            <a class="tb-item" href="${base}account/">Tài khoản của tôi</a>
            ${user.role === 'ADMIN' ? `<a class="tb-item" href="${base}admin/">Trang quản trị</a>` : ''}
            <button type="button" class="tb-item" data-act="logout">Đăng xuất</button>
          </div>`;
      } else {
        account = `
          <button class="tb-signin" type="button" data-act="toggle" aria-haspopup="true" aria-expanded="${this.open === 'login'}">Đăng nhập</button>
          <div class="tb-pop tb-login" ${this.open === 'login' ? '' : 'hidden'}>
            <form>
              <label>Email<input type="email" name="email" required autocomplete="username" value="${esc(this.email)}"></label>
              <label>Mật khẩu<input type="password" name="password" required autocomplete="current-password"></label>
              ${this.error ? `<p class="tb-err" role="alert">${esc(this.error)}</p>` : ''}
              <button class="tb-submit" type="submit" ${this.busy ? 'disabled' : ''}>${this.busy ? 'Đang đăng nhập…' : 'Đăng nhập'}</button>
              <p class="tb-hint">Thẻ ôn tập cần đăng nhập để lưu bộ thẻ và tiến độ. Tài khoản đã xác minh được gửi file lớn và lưu file trên mây.</p>
            </form>
          </div>`;
      }
    }

    this.innerHTML = `
      <div class="tb-bar">
        <a class="tb-brand" href="${home}">${BOX}<span>Hộp đồ nghề</span></a>
        <nav class="tb-tools" aria-label="Công cụ">${nav}</nav>
        <div class="tb-acct">${themeBtn}${account}</div>
      </div>`;
  }
}

if (!customElements.get('tb-art')) customElements.define('tb-art', TbArt);
if (!customElements.get('tb-topbar')) customElements.define('tb-topbar', TbTopbar);
