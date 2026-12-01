// Sign-in for File transfer: a thin wrapper over the shared sign-in (../shared/auth.js).
// Refresh token: HttpOnly cookie; access token: localStorage['tb-auth'], shared with the top bar and other tabs.
// Signing in / out anywhere fires the window event 'tb-auth' and every subscriber is told.
import { deviceName } from './transfer/session.js';
import {
  accessToken, authFetch, login, logout, readAuth, refresh, setAuthBase,
} from '../shared/auth.js';

const EVENT = 'tb-auth';
const VERIFIED = ['VERIFIED_USER', 'ADMIN'];

export class Auth {
  constructor(baseUrl) {
    this.base = (baseUrl || '').replace(/\/+$/, '');
    if (this.base) setAuthBase(this.base);
    this.listeners = new Set();
    this.state = readAuth();   // { access, accessExp, user }
    if (typeof window !== 'undefined') {
      window.addEventListener(EVENT, () => {
        this.state = readAuth();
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

  login(email, password) { return login(email, password, `${deviceName()} · Chuyển File`); }

  logout() { return logout(); }

  /** A valid access token (refreshed if about to expire), or null when signed out. */
  accessToken() { return accessToken(); }

  refresh() { return refresh(); }

  /** fetch with the access token; on 401 refresh and retry once. */
  fetch(url, opts = {}) { return authFetch(url, opts); }
}
