export const MAX_NOTE_TITLE = 200;
export const MAX_NOTE_CONTENT = 100_000;
export const AUTOSAVE_DELAY = 5_000;

async function json(response) {
  if (response.ok) return response.status === 204 ? null : response.json();
  let message;
  try { message = (await response.json()).message; } catch { /* Gateway may return HTML. */ }
  if (response.status === 401) message = 'Phiên đăng nhập đã hết. Đăng nhập lại để lưu ghi chú.';
  if (response.status === 403) message = 'Chỉ tài khoản đã xác minh mới dùng được My Note.';
  const error = new Error(message || `Không lưu được ghi chú (${response.status}). Thử lại nhé.`);
  error.status = response.status;
  throw error;
}

export class MyNotesApi {
  constructor(auth) { this.auth = auth; }
  list() { return this.auth.fetch('api/my-notes').then(json); }
  get(id) { return this.auth.fetch(`api/my-notes/${encodeURIComponent(id)}`).then(json); }
  save(note) {
    return this.auth.fetch(`api/my-notes/${encodeURIComponent(note.id)}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: note.title, content: note.content, version: note.version }),
    }).then(json);
  }
  remove(id, version) {
    return this.auth.fetch(`api/my-notes/${encodeURIComponent(id)}?version=${version}`, { method: 'DELETE' }).then(json);
  }
}

/** One editor, one write in flight. A response only acknowledges the text it actually saved. */
export class NoteDraft {
  constructor({ write, onSaved = () => {} }) {
    this.write = write;
    this.onSaved = onSaved;
    this.listeners = new Set();
    this.timer = null;
    this.inFlight = null;
    this.composing = false;
    this.disposed = false;
    this.load();
  }

  subscribe = (listener) => { this.listeners.add(listener); return () => this.listeners.delete(listener); };
  getSnapshot = () => this.state;

  emit(patch) {
    this.state = { ...this.state, ...patch };
    this.state.dirty = this.state.title !== this.state.savedTitle || this.state.content !== this.state.savedContent;
    for (const listener of this.listeners) listener();
  }

  load(note) {
    this.cancelTimer();
    this.composing = false;
    this.emit({ id: note?.id || crypto.randomUUID(), version: note?.version ?? null,
      title: note?.title || '', content: note?.content || '', savedTitle: note?.title || '', savedContent: note?.content || '',
      updatedAt: note?.updatedAt || null, status: note ? 'saved' : 'idle', error: '', conflict: false });
  }

  restore(cached) {
    if (!cached || typeof cached.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(cached.id)
      || !['title', 'content', 'savedTitle', 'savedContent'].every((k) => typeof cached[k] === 'string')
      || cached.title.length > MAX_NOTE_TITLE || cached.content.length > MAX_NOTE_CONTENT
      || (cached.version !== null && !Number.isSafeInteger(cached.version))) return false;
    this.emit({ id: cached.id, version: cached.version, title: cached.title, content: cached.content,
      savedTitle: cached.savedTitle, savedContent: cached.savedContent, updatedAt: cached.updatedAt || null,
      status: 'dirty', error: '', conflict: false });
    this.lastEdit = Date.now();
    return this.state.dirty;
  }

  edit(field, value) {
    if (!['title', 'content'].includes(field)) return;
    this.lastEdit = Date.now();
    this.emit({ [field]: value, status: this.inFlight ? 'saving' : 'dirty',
      ...(this.state.conflict ? {} : { error: '' }) });
    this.schedule();
  }

  setComposing(value) {
    this.composing = value;
    this.lastEdit = Date.now();
    if (value) this.cancelTimer(); else this.schedule();
  }

  cancelTimer() { clearTimeout(this.timer); this.timer = null; }
  schedule() {
    this.cancelTimer();
    if (this.disposed || this.composing || !this.state.dirty || this.state.error) return;
    this.timer = setTimeout(() => { this.timer = null; void this.save(false); },
      Math.max(0, (this.lastEdit || Date.now()) + AUTOSAVE_DELAY - Date.now()));
  }

  async save(manual = true) {
    this.cancelTimer();
    if (this.inFlight) {
      const ok = await this.inFlight;
      if (!ok) return false;
      return manual && this.state.dirty ? this.save(true) : !this.state.dirty;
    }
    if (!this.state.dirty) return true;
    if (this.composing || this.state.conflict || this.disposed) return false;
    const snapshot = { ...this.state };
    this.emit({ status: 'saving', error: '' });
    this.inFlight = (async () => {
      try {
        const saved = await this.write(snapshot);
        this.emit({ version: saved.version, updatedAt: saved.updatedAt,
          savedTitle: snapshot.title, savedContent: snapshot.content, status: 'saved', error: '', conflict: false });
        this.onSaved(saved);
        return true;
      } catch (error) {
        this.emit({ status: 'error', error: error.message || 'Mất kết nối. Bản nháp vẫn được giữ lại.',
          conflict: error.status === 409 || error.status === 404 });
        return false;
      }
    })();
    const ok = await this.inFlight;
    this.inFlight = null;
    this.schedule();
    return ok;
  }

  copy() {
    const old = this.state;
    this.load();
    this.edit('title', `${old.title || 'Ghi chú'} (bản sao)`.slice(0, MAX_NOTE_TITLE));
    this.edit('content', old.content);
  }

  resume() { this.disposed = false; this.schedule(); }
  dispose() { this.disposed = true; this.cancelTimer(); }
}
