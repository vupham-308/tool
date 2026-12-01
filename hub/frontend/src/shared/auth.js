// Sign-in shared by every page of the toolbox (top bar, study quiz, file transfer, admin, account).
//
// Where things are kept:
//   refresh token -> HttpOnly cookie set by user-service (header "X-Auth-Mode: cookie"); page scripts never see it.
//                    Path-limited to /user-service/api/auth, SameSite=Strict.
//   access token  -> localStorage['tb-auth'] = { access, accessExp, user } (15 minutes), shared by all tabs.
// So a new tab / a browser restart stays signed in until the session ends (unused 30 days / 90 days max).
//
// Every change fires the window event 'tb-auth' (also when another tab signs in / out / refreshes).
// Only one tab refreshes at a time (Web Locks); the others pick up the new access token from localStorage.

const KEY = 'tb-auth';
const EVENT = 'tb-auth';
const MODE = { 'X-Auth-Mode': 'cookie' };
const EARLY = 30_000;   // refresh this long before the access token expires

let base = '/user-service';

/** user-service address seen by the browser (same site: the refresh cookie is SameSite=Strict). */
export function setAuthBase(url) {
  if (url) base = String(url).replace(/\/+$/, '');
}
export const authBase = () => base;

/** { access, accessExp, user } or null. */
export function readAuth() {
  try { return JSON.parse(localStorage.getItem(KEY) || 'null'); } catch { return null; }
}

function write(state, source) {
  try {
    if (state) localStorage.setItem(KEY, JSON.stringify(state));
    else localStorage.removeItem(KEY);
  } catch { /* storage blocked by the browser */ }
  emit(source);
}

function emit(source) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { source } }));
}

/** Saves a token response from /api/auth/login or /refresh (the refresh token itself is in the cookie). */
function saveTokens(t, source) {
  write({ access: t.accessToken, accessExp: Date.now() + (Number(t.expiresIn) || 900) * 1000, user: t.user }, source);
}

/** Updates the signed-in user shown everywhere (e.g. after renaming on the account page). */
export function updateUser(patch) {
  const s = readAuth();
  if (!s?.user) return;
  write({ ...s, user: { ...s.user, ...patch } }, 'account');
}

async function readError(resp) {
  try { return (await resp.json()).message; } catch { return null; }
}

/** Signs in; throws Error with the server's message. */
export async function login(email, password, deviceName) {
  const resp = await fetch(base + '/api/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...MODE },
    body: JSON.stringify({ email, password, deviceName }),
  });
  if (!resp.ok) throw new Error((await readError(resp)) || `Đăng nhập không thành công (mã ${resp.status}).`);
  saveTokens(await resp.json(), 'login');
}

/** Signs out here and in every other tab; the server ends the session and clears the cookie. */
export async function logout() {
  write(null, 'logout');
  try {
    await fetch(base + '/api/auth/logout', { method: 'POST', credentials: 'same-origin', headers: MODE });
  } catch { /* offline: the session will expire on its own */ }
}

/* ---------------- refresh ---------------- */

let refreshing = null;

/**
 * Gets a new access token with the refresh cookie. stale: the access token the caller found too old / rejected;
 * if another tab already replaced it, nothing is sent. Concurrent calls share one request.
 */
export function refresh(stale = readAuth()?.access) {
  if (!refreshing) {
    const run = () => doRefresh(stale);
    const locked = navigator.locks?.request ? navigator.locks.request('tb-auth-refresh', run) : run();
    refreshing = locked.finally(() => { refreshing = null; });
  }
  return refreshing;
}

async function doRefresh(stale, retry = true) {
  const s = readAuth();
  if (!s) return;
  // Another tab refreshed while this one waited for the lock
  if (s.access !== stale && Date.now() < s.accessExp - EARLY) return;
  let resp;
  try {
    resp = await fetch(base + '/api/auth/refresh', { method: 'POST', credentials: 'same-origin', headers: MODE });
  } catch {
    return;   // offline: keep the state, try again later
  }
  if (resp.status === 409) {
    // The cookie was just replaced by a request still in flight: the browser has the newer cookie now, try once more
    if (retry) { await new Promise((r) => setTimeout(r, 400)); return doRefresh(stale, false); }
    return;
  }
  if (!resp.ok) { write(null, 'expired'); return; }   // session ended / revoked: signed out everywhere
  saveTokens(await resp.json(), 'refresh');
}

/** A valid access token (refreshed when about to expire), or null when signed out. */
export async function accessToken() {
  const s = readAuth();
  if (!s) return null;
  if (Date.now() > s.accessExp - EARLY) await refresh(s.access);
  return readAuth()?.access || null;
}

/** The current access token without waiting (pages being closed: no time to refresh). */
export function cachedToken() {
  const s = readAuth();
  return s && Date.now() < s.accessExp ? s.access : null;
}

/** fetch with the access token; on 401 refreshes once and retries. */
export async function authFetch(url, opts = {}) {
  let used = null;
  const send = async () => {
    used = opts.keepalive ? cachedToken() : await accessToken();
    const headers = { ...(opts.headers || {}) };
    if (used) headers.Authorization = `Bearer ${used}`;
    return fetch(url, { ...opts, headers });
  };
  let resp = await send();
  if (resp.status === 401 && readAuth() && !opts.keepalive) {
    await refresh(used);
    if (readAuth()) resp = await send();
  }
  return resp;
}

/* ---------------- other tabs & moving old sign-ins ---------------- */

if (typeof window !== 'undefined') {
  // localStorage changed in another tab (sign-in, sign-out, refresh): tell this tab's listeners
  window.addEventListener('storage', (e) => { if (e.key === KEY || e.key === null) emit('other-tab'); });

  // Sign-ins made before this version kept both tokens in sessionStorage: move the refresh token into the cookie
  // (one refresh with it in the body) so nobody has to sign in again.
  try {
    const old = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    sessionStorage.removeItem(KEY);
    if (old?.refresh && !readAuth()) {
      fetch(base + '/api/auth/refresh', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', ...MODE },
        body: JSON.stringify({ refreshToken: old.refresh }),
      }).then(async (resp) => { if (resp.ok) saveTokens(await resp.json(), 'migrate'); }, () => {});
    }
  } catch { /* storage blocked */ }
}
