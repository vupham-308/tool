// Sign-in with a user-service account (15-minute access token + refresh token).
// Stored in sessionStorage: gone when the tab closes, not shared with other tabs.
// Shares the 'tb-auth' key with the toolbox top bar (../shared/toolbox.js): signing in / out
// in the top bar or here fires the window event 'tb-auth' so the other side reloads.
import { deviceName } from './transfer/session.js';

const KEY = 'tb-auth';
const EVENT = 'tb-auth';
const VERIFIED = ['VERIFIED_USER', 'ADMIN'];

async function readError(resp) {
  try { return (await resp.json()).message; } catch { return null; }
}

export class Auth {
  constructor(baseUrl) {
    this.base = baseUrl;
    this.listeners = new Set();
    this.state = null; // { access, refresh, accessExp, user }
    this.refreshing = null;
    try { this.state = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { /* blocked */ }
    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT, (e) => {
        if (e.detail?.source === this) return;
        try { this.state = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { this.state = null; }
        for (const fn of this.listeners) fn();
      });
    }
  }

  get enabled() { return !!this.base; }
  get user() { return this.state?.user || null; }
  get verified() { return VERIFIED.includes(this.state?.user?.role); }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  async login(email, password) {
    const resp = await this.#post('/api/auth/login', { email, password, deviceName: `${deviceName()} · Chuyển File` });
    if (!resp.ok) throw new Error((await readError(resp)) || `Đăng nhập không thành công (${resp.status}).`);
    this.#save(await resp.json());
  }

  async logout() {
    const refresh = this.state?.refresh;
    this.#clear();
    if (refresh) this.#post('/api/auth/logout', { refreshToken: refresh }).catch(() => {});
  }

  /** A valid access token (refreshed if about to expire), or null when signed out. */
  async accessToken() {
    if (!this.state) return null;
    if (Date.now() > this.state.accessExp - 30_000) await this.refresh();
    return this.state?.access || null;
  }

  /** Refresh once even if many callers ask at the same time. */
  refresh() {
    if (!this.refreshing) {
      this.refreshing = this.#doRefresh().finally(() => { this.refreshing = null; });
    }
    return this.refreshing;
  }

  /** fetch with the access token; on 401 refresh and retry once. */
  async fetch(url, opts = {}) {
    const send = async () => {
      const token = await this.accessToken();
      const headers = { ...(opts.headers || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;
      return fetch(url, { ...opts, headers });
    };
    let resp = await send();
    if (resp.status === 401 && this.state) {
      await this.refresh();
      resp = await send();
    }
    return resp;
  }

  async #doRefresh() {
    const rt = this.state?.refresh;
    if (!rt) return;
    let resp;
    try {
      resp = await this.#post('/api/auth/refresh', { refreshToken: rt });
    } catch {
      return; // offline: keep as is, try again later
    }
    if (resp.status === 409) {
      // Another tab just refreshed: read the latest token
      try { this.state = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { /* ignore */ }
      return;
    }
    if (!resp.ok) {
      this.#clear();
      return;
    }
    this.#save(await resp.json());
  }

  #post(path, body) {
    return fetch(this.base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  #save(t) {
    this.state = {
      access: t.accessToken,
      refresh: t.refreshToken,
      accessExp: Date.now() + (Number(t.expiresIn) || 900) * 1000,
      user: t.user,
    };
    try { sessionStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* ignore */ }
    this.#emit();
  }

  #clear() {
    this.state = null;
    try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
    this.#emit();
  }

  #emit() {
    for (const fn of this.listeners) fn();
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: { source: this } }));
  }
}
