// "My file" text notes (/api/notes): any signed-in account; every device of the account sees them until they expire.

async function json(resp) {
  if (resp.ok) return resp.status === 204 ? null : resp.json();
  let message = null;
  try { message = (await resp.json()).message; } catch { /* nginx may return HTML */ }
  const err = new Error(message || `Máy chủ báo lỗi (${resp.status}).`);
  err.status = resp.status;
  throw err;
}

const send = (method, obj) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) });

/** Longest note (characters), same as the server. */
export const MAX_NOTE = 20_000;

export class Notes {
  constructor(auth) {
    this.auth = auth;
  }

  list() { return this.auth.fetch('api/notes').then(json); }

  create(text, retentionMinutes) { return this.auth.fetch('api/notes', send('POST', { text, retentionMinutes })).then(json); }

  extend(id, retentionMinutes) { return this.auth.fetch(`api/notes/${id}`, send('PATCH', { retentionMinutes })).then(json); }

  remove(id) { return this.auth.fetch(`api/notes/${id}`, { method: 'DELETE' }).then(json); }
}
