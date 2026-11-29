// Sign-in with a user-service account (15-minute access token + refresh token), like src/file-transfer/auth.js.
// Stored in sessionStorage['tb-auth']: gone when the tab closes. Shares the key with the top bar (src/shared/toolbox.js):
// signing in / out in the top bar or here fires the window event 'tb-auth' so the other side reloads.

const KEY = 'tb-auth';
const EVENT = 'tb-auth';

const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch { return null; } };

export class Auth {
  constructor(baseUrl) {
    this.base = (baseUrl || '').replace(/\/+$/, '');
    this.listeners = new Set();
    this.state = read(); // { access, refresh, accessExp, user }
    this.refreshing = null;
    window.addEventListener(EVENT, (e) => {
      if (e.detail?.source === this) return;
      this.state = read();
      for (const fn of this.listeners) fn();
    });
  }

  /** { id, email, displayName, role } or null. */
  get user() { return this.state?.user || null; }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A valid access token (refreshed if about to expire), or null when signed out. */
  async accessToken() {
    if (!this.state) return null;
    if (Date.now() > this.state.accessExp - 30_000) await this.refresh();
    return this.state?.access || null;
  }

  /** The current token without waiting for a refresh (used when leaving the tab, no time to wait). */
  cachedToken() {
    return this.state && Date.now() < this.state.accessExp ? this.state.access : null;
  }

  /** Refresh once even if many callers ask at the same time. */
  refresh() {
    if (!this.refreshing) this.refreshing = this.#doRefresh().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  /** fetch with the access token; on 401 refresh and retry once. */
  async fetch(url, opts = {}) {
    const send = async () => {
      const token = opts.keepalive ? this.cachedToken() : await this.accessToken();
      const headers = { ...(opts.headers || {}) };
      if (token) headers.Authorization = `Bearer ${token}`;
      return fetch(url, { ...opts, headers });
    };
    let resp = await send();
    if (resp.status === 401 && this.state && !opts.keepalive) {
      await this.refresh();
      if (this.state) resp = await send();
    }
    return resp;
  }

  async #doRefresh() {
    const rt = this.state?.refresh;
    if (!rt || !this.base) return;
    let resp;
    try {
      resp = await fetch(this.base + '/api/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: rt }),
      });
    } catch {
      return; // offline: keep as is, try again later
    }
    if (resp.status === 409) { this.state = read(); return; } // another tab just refreshed: read the latest token
    if (!resp.ok) { this.#write(null); return; }
    const t = await resp.json();
    this.#write({
      access: t.accessToken,
      refresh: t.refreshToken,
      accessExp: Date.now() + (Number(t.expiresIn) || 900) * 1000,
      user: t.user,
    });
  }

  #write(state) {
    this.state = state;
    try {
      if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
      else sessionStorage.removeItem(KEY);
    } catch { /* blocked */ }
    for (const fn of this.listeners) fn();
    window.dispatchEvent(new CustomEvent(EVENT, { detail: { source: this } }));
  }
}
