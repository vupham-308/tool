// Calls every service's admin API through the gateway with the shared sign-in (../shared/auth.js: access token in
// localStorage['tb-auth'], refresh token in an HttpOnly cookie). On 401 it refreshes and retries once.
import { authFetch, readAuth } from '../shared/auth.js';

export const USERS = '/user-service';
export const QUIZ = '/study-quiz';
export const FILES = '/file-transfer';
export const GATEWAY = '/gateway';

export class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

/** fetch JSON; on error throws ApiError with the server's message (or a Vietnamese message when offline). */
export async function api(path, { method = 'GET', body } = {}) {
  let resp;
  try {
    resp = await authFetch(path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Không kết nối được máy chủ.');
  }
  if (resp.status === 204) return null;
  let data = null;
  try { data = await resp.json(); } catch { /* no JSON body */ }
  if (!resp.ok) throw new ApiError(resp.status, data?.message || `Yêu cầu không thành công (mã ${resp.status}).`);
  return data;
}

export { readAuth };

export const qs = (o) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== null && v !== '') p.set(k, v);
  const s = p.toString();
  return s ? '?' + s : '';
};
