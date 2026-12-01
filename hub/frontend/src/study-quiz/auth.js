// Sign-in for Study quiz: a thin wrapper over the shared sign-in (../shared/auth.js) with the interface the study
// store uses. Refresh token: HttpOnly cookie; access token: localStorage['tb-auth'], shared with the top bar and other
// tabs. Signing in / out anywhere fires the window event 'tb-auth' and every subscriber is told.
import { accessToken, authFetch, cachedToken, readAuth, refresh, setAuthBase } from '../shared/auth.js';

const EVENT = 'tb-auth';

export class Auth {
  constructor(baseUrl) {
    this.listeners = new Set();
    this.base = baseUrl;
    this.state = readAuth();   // { access, accessExp, user }
    window.addEventListener(EVENT, () => {
      this.state = readAuth();
      for (const fn of this.listeners) fn();
    });
  }

  get base() { return this._base; }
  set base(url) { this._base = (url || '').replace(/\/+$/, ''); setAuthBase(this._base); }

  /** { id, email, displayName, role } or null. */
  get user() { return this.state?.user || null; }

  subscribe(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A valid access token (refreshed if about to expire), or null when signed out. */
  accessToken() { return accessToken(); }

  /** The current token without waiting for a refresh (used when leaving the tab, no time to wait). */
  cachedToken() { return cachedToken(); }

  refresh() { return refresh(); }

  /** fetch with the access token; on 401 refresh and retry once. */
  fetch(url, opts = {}) { return authFetch(url, opts); }
}
