// Calls every service's admin API through the gateway with the access token from sessionStorage['tb-auth']
// (shared with <tb-topbar>). When the token is about to expire / on 401 it refreshes with the refresh token and retries once.
import { readAuth } from '../shared/toolbox.js';

const KEY = 'tb-auth';
export const USERS = '/user-service';
export const QUIZ = '/study-quiz';
export const FILES = '/file-transfer';

let refreshing = null;

function save(state) {
  try {
    if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
    else sessionStorage.removeItem(KEY);
  } catch { /* storage blocked by the browser */ }
  window.dispatchEvent(new CustomEvent('tb-auth', { detail: { source: 'admin' } }));
}

async function doRefresh() {
  const rt = readAuth()?.refresh;
  if (!rt) return;
  let resp;
  try {
    resp = await fetch(USERS + '/api/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    });
  } catch {
    return; // offline: keep as is
  }
  if (resp.status === 409) return; // another tab just refreshed, sessionStorage already has the new token
  if (!resp.ok) { save(null); return; }
  const t = await resp.json();
  save({ access: t.accessToken, refresh: t.refreshToken, accessExp: Date.now() + (Number(t.expiresIn) || 900) * 1000, user: t.user });
}

function refresh() {
  if (!refreshing) refreshing = doRefresh().finally(() => { refreshing = null; });
  return refreshing;
}

async function token() {
  const s = readAuth();
  if (!s) return null;
  if (Date.now() > (s.accessExp || 0) - 30_000) await refresh();
  return readAuth()?.access || null;
}

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** fetch JSON; on error throws ApiError with the server's message (or a Vietnamese message when offline). */
export async function api(path, { method = 'GET', body } = {}) {
  const send = async () => {
    const headers = {};
    const t = await token();
    if (t) headers.Authorization = `Bearer ${t}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  };
  let resp;
  try {
    resp = await send();
    if (resp.status === 401 && readAuth()) { await refresh(); resp = await send(); }
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ.');
  }
  if (resp.status === 204) return null;
  let data = null;
  try { data = await resp.json(); } catch { /* no JSON body */ }
  if (!resp.ok) throw new ApiError(resp.status, data?.message || `Yêu cầu không thành công (mã ${resp.status}).`);
  return data;
}

export const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
};
