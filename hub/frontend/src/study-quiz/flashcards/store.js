import { useEffect, useReducer, useState } from 'react';
import { createApi } from '../api.js';
import { gradeChoice, isChoice, cardProblem, newFlashcard, uid } from './utils.js';

/*
 * "Edit in place then commit()" data store: views mutate card / set objects then call commit() to re-render and save.
 *   - Signed out (LocalStore): saved in the browser's localStorage as before.
 *   - Signed in (ServerStore): sets + progress on the server (/api/sets). commit() compares with the last sync:
 *       set content changed -> save the whole set ~1 second after editing stops (PUT with version; 409 = edited elsewhere -> reload);
 *       known / selected    -> added to the "pending" queue (localStorage, survives reloads / connection drops),
 *                              sent in batches every 30 seconds, at 50 answers, or when leaving the tab (fetch keepalive).
 */

const LS = 'study-quiz.v1';
const PENDING = 'study-quiz.pending.v1';
const CURRENT = 'study-quiz.current.';

// Versions before the rename stored data under "theontap.*": move it once so guests keep their sets and progress.
(function migrateLegacyKeys() {
  try {
    const old = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('theontap.')) old.push(k);
    }
    for (const k of old) {
      const nk = 'study-quiz.' + k.slice('theontap.'.length);
      if (localStorage.getItem(nk) === null) localStorage.setItem(nk, localStorage.getItem(k));
      localStorage.removeItem(k);
    }
  } catch { /* storage blocked or full */ }
})();
const SAVE_DELAY = 900;
const FLUSH_EVERY = 30_000;
const FLUSH_AT = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const SAMPLE = [
  ['Deadline', 'Hạn chót hoàn thành công việc'], ['Agenda', 'Chương trình nghị sự của cuộc họp'], ['Invoice', 'Hóa đơn thanh toán'],
  ['Colleague', 'Đồng nghiệp'], ['Negotiate', 'Đàm phán, thương lượng'], ['Promotion', 'Sự thăng chức'], ['Resign', 'Từ chức, xin nghỉ việc'],
  ['Budget', 'Ngân sách'], ['Feedback', 'Ý kiến phản hồi'], ['Contract', 'Hợp đồng'], ['Revenue', 'Doanh thu'], ['Shareholder', 'Cổ đông'],
  ['Recruit', 'Tuyển dụng'], ['Overtime', 'Làm thêm giờ'], ['Proposal', 'Bản đề xuất'],
];

export const mkCards = (pairs) => pairs.map(([k, a]) => newFlashcard(k, a));
export const sampleSet = () => ({ id: 'mau', name: 'Từ vựng tiếng Anh công sở', sample: true, cards: mkCards(SAMPLE), created: Date.now() });

export const canEdit = (set) => !!set && (set.role === 'OWNER' || set.role === 'EDITOR');
export const isOwner = (set) => !!set && set.role === 'OWNER';

/* ---------------- conversion to / from the server ---------------- */

function fromServer(q, p) {
  const c = {
    key: q.id, id: q.id, type: q.type, k: q.prompt, a: q.answer || '', explain: q.explain || '',
    options: q.options || [], correct: q.correct || [], multi: !!q.multi, known: !!p?.isCorrect, selected: p?.selected || null,
  };
  if (!isChoice(c)) { delete c.options; delete c.correct; delete c.multi; }
  return c;
}

function toServer(c) {
  const base = { id: UUID.test(c.id) ? c.id : null, prompt: String(c.k).trim(), explain: String(c.explain || '').trim() || null };
  return isChoice(c)
    ? { ...base, type: 'CHOICE', options: c.options.map((o) => ({ id: o.id, text: String(o.text).trim() })), correct: c.correct, multi: !!c.multi }
    : { ...base, type: 'FLASHCARD', answer: String(c.a).trim() };
}

const contentKey = (name, cards) => JSON.stringify([name, cards.map((c) => (isChoice(c)
  ? [c.id, 'C', c.k, c.options, c.correct, !!c.multi, c.explain || '']
  : [c.id, 'F', c.k, c.a, c.explain || '']))]);
const progKey = (c) => JSON.stringify([!!c.known, c.selected || null]);
const BLANK = progKey({ known: false, selected: null });

/** Local set -> list of questions to send to the server (invalid ones are dropped). */
const uploadable = (cards) => cards.filter((c, i) => !cardProblem(c, i)).map(toServer);

function loadLocal() {
  let store = null;
  try { store = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { store = null; }
  if (!store || !Array.isArray(store.sets) || !store.sets.length) store = { sets: [sampleSet()], current: 'mau' };
  for (const s of store.sets) {
    s.role = 'OWNER';
    s.loaded = true;
    for (const c of s.cards) { c.key = c.key || c.id; c.type = c.type || 'FLASHCARD'; }
  }
  return store;
}

const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch { return []; } };
const writePending = (list) => { try { localStorage.setItem(PENDING, JSON.stringify(list)); } catch { /* out of space / blocked */ } };

/* ---------------- signed out ---------------- */

class LocalStore {
  constructor(bump) {
    this.mode = 'local';
    this.userId = null;
    this.ready = true;
    this.bump = bump;
    this.store = loadLocal();
    this.saving = { state: 'saved' };
    this.timer = null;
    this.onToast = () => {};
    this.persist = this.persist.bind(this);
  }

  start() { window.addEventListener('pagehide', this.persist); }

  dispose() {
    if (this.timer) { clearTimeout(this.timer); this.persist(); }
    window.removeEventListener('pagehide', this.persist);
  }

  get cur() { return this.store.sets.find((s) => s.id === this.store.current) || this.store.sets[0] || null; }

  persist() {
    this.timer = null;
    try { localStorage.setItem(LS, JSON.stringify(this.store)); } catch { /* out of space / blocked */ }
  }

  commit() {
    this.bump();
    clearTimeout(this.timer);
    this.timer = setTimeout(this.persist, 150);
  }

  async select(id) { this.store.current = id; this.commit(); }

  async createSet(name, cards) {
    const s = { id: uid(), name, cards, created: Date.now(), role: 'OWNER', loaded: true };
    this.store.sets.push(s);
    this.store.current = s.id;
    this.commit();
    return s;
  }

  async createEmptySet() { return this.createSet('Bộ thẻ mới', []); }

  async deleteSet(set) {
    this.store.sets = this.store.sets.filter((x) => x.id !== set.id);
    if (!this.store.sets.length) this.store.sets.push(Object.assign(sampleSet(), { role: 'OWNER', loaded: true }));
    this.store.current = this.store.sets[0].id;
    this.commit();
  }

  async resetProgress(set) {
    set.cards.forEach((c) => { c.known = false; c.selected = null; });
    this.commit();
  }
}

/* ---------------- signed in ---------------- */

class ServerStore {
  constructor(auth, bump) {
    this.mode = 'server';
    this.auth = auth;
    this.userId = auth.user.id;
    this.api = createApi(auth);
    this.bump = () => { if (!this.disposed) bump(); };
    this.store = { sets: [], current: null };
    this.ready = false;
    this.error = null;
    this.saving = { state: 'saved', msg: '' };   // saved | dirty | saving | invalid | error
    this.contentSnap = new Map();                // setId -> content at the last save
    this.cardSnap = new WeakMap();               // card -> known/selected at the last sync
    this.saveTimer = null;
    this.inFlight = false;
    this.pending = readPending();
    this.onToast = () => {};
    // Sets saved on this device (while signed out), offered for upload to the account
    this.localSets = loadLocal().sets.filter((s) => !s.sample && s.cards.length);
    this.onHide = () => { if (document.visibilityState === 'hidden') { this.saveNow(); this.flush(true); } };
    this.onPageHide = () => this.flush(true);
  }

  async start() {
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onPageHide);
    this.interval = setInterval(() => this.flush(), FLUSH_EVERY);
    await this.reloadList();
    this.flush();
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.interval);
    clearTimeout(this.saveTimer);
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onPageHide);
  }

  get cur() { return this.store.sets.find((s) => s.id === this.store.current) || null; }

  /* ---------- loading data ---------- */

  async reloadList() {
    let list;
    try {
      list = await this.api.listSets();
    } catch (e) {
      this.error = e.message;
      this.ready = true;
      this.bump();
      return;
    }
    const old = new Map(this.store.sets.map((s) => [s.id, s]));
    this.store.sets = list.map((x) => {
      const s = old.get(x.id) || { id: x.id, cards: [], loaded: false };
      s.role = x.role;
      s.ownerEmail = x.ownerEmail;
      s.questionCount = x.questionCount;
      s.correctCount = x.correctCount;
      if (!s.loaded) { s.name = x.name; s.version = x.version; }
      return s;
    });
    let want = this.store.current;
    try { want = want || localStorage.getItem(CURRENT + this.userId); } catch { /* ignore */ }
    this.store.current = this.store.sets.some((s) => s.id === want) ? want : this.store.sets[0]?.id || null;
    this.error = null;
    this.ready = true;
    this.bump();
    if (this.cur && !this.cur.loaded) await this.load(this.cur.id);
  }

  async load(id) {
    const s = this.store.sets.find((x) => x.id === id);
    if (!s) return;
    s.loading = true;
    s.loadError = null;
    this.bump();
    try {
      const d = await this.api.getSet(id);
      s.name = d.name;
      s.role = d.role;
      s.ownerEmail = d.ownerEmail;
      s.version = d.version;
      s.cards = d.questions.map((q) => fromServer(q, d.progress[q.id]));
      this.applyPending(s);
      s.cards.forEach((c) => this.cardSnap.set(c, progKey(c)));
      this.contentSnap.set(s.id, contentKey(s.name, s.cards));
      s.loaded = true;
      if (this.store.current === s.id) this.saving = { state: 'saved', msg: '' };
    } catch (e) {
      if (e.status === 404) this.gone(s);
      else s.loadError = e.message;
    } finally {
      s.loading = false;
      this.bump();
    }
  }

  /** The set is no longer accessible (deleted / access revoked). */
  gone(s) {
    this.onToast('Bộ “' + s.name + '” không còn (đã bị xoá hoặc bị thu hồi quyền).');
    this.drop(s);
  }

  drop(s) {
    this.store.sets = this.store.sets.filter((x) => x.id !== s.id);
    this.pending = this.pending.filter((e) => !(e.userId === this.userId && e.setId === s.id));
    writePending(this.pending);
    if (this.store.current === s.id) {
      this.store.current = this.store.sets[0]?.id || null;
      if (this.cur && !this.cur.loaded) this.load(this.cur.id);
    }
    this.bump();
  }

  async select(id) {
    if (this.saveTimer) this.saveNow();
    this.store.current = id;
    try { localStorage.setItem(CURRENT + this.userId, id); } catch { /* ignore */ }
    this.saving = { state: 'saved', msg: '' };
    this.bump();
    const s = this.cur;
    if (s && !s.loaded) await this.load(id);
  }

  /* ---------- commit: compare and sync ---------- */

  commit() {
    const s = this.cur;
    if (s?.loaded) {
      this.diffProgress(s);
      this.diffContent(s);
    }
    this.bump();
  }

  diffContent(s) {
    if (!canEdit(s)) return;
    if (contentKey(s.name, s.cards) === this.contentSnap.get(s.id)) {
      if (this.saving.state !== 'saving' && this.saving.state !== 'error') this.saving = { state: 'saved', msg: '' };
      return;
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const problem = s.cards.map(cardProblem).find(Boolean);
    if (problem) { this.saving = { state: 'invalid', msg: problem }; return; }
    if (this.saving.state !== 'saving') this.saving = { state: 'dirty', msg: '' };
    this.saveTimer = setTimeout(() => this.saveSet(s), SAVE_DELAY);
  }

  /** Save right away (e.g. before switching sets / leaving the tab) if a save is pending. */
  saveNow() {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    const s = this.cur;
    if (s) this.saveSet(s);
  }

  async saveSet(s) {
    this.saveTimer = null;
    if (this.inFlight) { this.again = s; return; }
    const sent = s.cards.slice();
    const copies = sent.map((c) => ({ ...c }));
    const name = s.name;
    this.inFlight = true;
    this.saving = { state: 'saving', msg: '' };
    this.bump();
    try {
      const d = await this.api.updateSet(s.id, s.version, name.trim() || 'Bộ thẻ chưa đặt tên', sent.map(toServer));
      s.version = d.version;
      d.questions.forEach((q, i) => { if (sent[i]) { sent[i].id = q.id; copies[i].id = q.id; } });
      this.contentSnap.set(s.id, contentKey(name, copies));
      this.saving = { state: 'saved', msg: '' };
      this.diffProgress(s);   // new card just got its real id: send its progress if any
    } catch (e) {
      if (e.status === 409) {
        this.onToast('Bộ này vừa được sửa ở nơi khác. Đã tải lại bản mới nhất.');
        this.inFlight = false;
        await this.load(s.id);
        return;
      }
      if (e.status === 404) { this.inFlight = false; this.gone(s); return; }
      if (e.status === 403) {
        this.onToast(e.message);
        this.inFlight = false;
        await this.reloadList();
        await this.load(s.id);
        return;
      }
      this.saving = { state: e.status === 400 ? 'invalid' : 'error', msg: e.message };
      if (!e.status) this.saveTimer = setTimeout(() => this.saveSet(s), 5000);   // offline: retry
    } finally {
      this.inFlight = false;
      this.bump();
    }
    const next = this.again;
    this.again = null;
    if (next) this.saveSet(next);
    else if (this.cur === s && this.saving.state === 'saved') this.diffContent(s);   // more edits happened while saving
  }

  diffProgress(s) {
    for (const c of s.cards) {
      if (!UUID.test(c.id)) continue;                 // new card not saved yet: wait for its real id
      const k = progKey(c);
      if (k === (this.cardSnap.get(c) ?? BLANK)) continue;
      this.cardSnap.set(c, k);
      this.enqueue(s.id, c);
    }
  }

  enqueue(setId, c) {
    const e = { userId: this.userId, setId, questionId: c.id, answeredAt: new Date().toISOString() };
    if (isChoice(c)) e.selected = c.selected || (c.known ? [...c.correct] : []);
    else e.isCorrect = !!c.known;
    this.pending = this.pending.filter((x) => !(x.userId === e.userId && x.setId === setId && x.questionId === c.id));
    this.pending.push(e);
    writePending(this.pending);
    if (this.pending.filter((x) => x.userId === this.userId).length >= FLUSH_AT) this.flush();
  }

  applyPending(s) {
    for (const e of this.pending) {
      if (e.userId !== this.userId || e.setId !== s.id) continue;
      const c = s.cards.find((x) => x.id === e.questionId);
      if (!c) continue;
      if (isChoice(c)) { c.selected = e.selected || []; c.known = gradeChoice(c, c.selected); }
      else c.known = !!e.isCorrect;
    }
  }

  /** Send the pending progress. keepalive: when leaving the tab (the browser still sends while the page closes). */
  async flush(keepalive = false) {
    if (this.flushing && !keepalive) return;
    const mine = this.pending.filter((e) => e.userId === this.userId);
    if (!mine.length) return;
    this.flushing = true;
    const bySet = new Map();
    mine.forEach((e) => bySet.set(e.setId, [...(bySet.get(e.setId) || []), e]));
    try {
      for (const [setId, list] of bySet) {
        const body = list.map(({ questionId, selected, isCorrect, answeredAt }) => ({ questionId, selected, isCorrect, answeredAt }));
        try {
          await this.api.saveProgress(setId, body, keepalive);
          this.removePending(list);
        } catch (e) {
          if (e.status === 404 || e.status === 400) this.removePending(list);   // set gone / invalid data: drop it
        }
      }
    } finally {
      this.flushing = false;
    }
  }

  removePending(list) {
    const done = new Set(list);
    this.pending = this.pending.filter((e) => !done.has(e));
    writePending(this.pending);
  }

  /* ---------- actions ---------- */

  async createSet(name, cards, { select = true } = {}) {
    const d = await this.api.createSet(name, uploadable(cards));
    const s = { id: d.id, name: d.name, role: d.role, ownerEmail: d.ownerEmail, version: d.version, loaded: true, cards: [] };
    s.cards = d.questions.map((q) => fromServer(q, null));
    s.cards.forEach((c) => this.cardSnap.set(c, progKey(c)));
    this.contentSnap.set(s.id, contentKey(s.name, s.cards));
    this.store.sets.unshift(s);
    if (select) {
      this.store.current = s.id;
      try { localStorage.setItem(CURRENT + this.userId, s.id); } catch { /* ignore */ }
      this.saving = { state: 'saved', msg: '' };
    }
    this.bump();
    return s;
  }

  createEmptySet() { return this.createSet('Bộ thẻ mới', []); }

  async deleteSet(set) {
    await this.api.deleteSet(set.id);
    this.drop(set);
  }

  async leaveSet(set) {
    await this.api.leaveSet(set.id);
    this.drop(set);
  }

  /** Reset progress: the server saves the current round to history and starts a new one. */
  async resetProgress(set) {
    await this.flush();
    await this.api.resetProgress(set.id);
    this.pending = this.pending.filter((e) => !(e.userId === this.userId && e.setId === set.id));
    writePending(this.pending);
    set.cards.forEach((c) => { c.known = false; c.selected = null; this.cardSnap.set(c, progKey(c)); });
    this.bump();
  }

  /** Upload the sets saved on this device (while signed out) to the account, with their "known" state. */
  async uploadLocal() {
    let done = 0;
    for (const local of this.localSets) {
      const valid = local.cards.filter((c, i) => !cardProblem(c, i));
      const s = await this.createSet(local.name, valid, { select: done === 0 });
      s.cards.forEach((c, i) => {
        const src = valid[i];
        if (!src) return;
        c.known = !!src.known;
        if (isChoice(c)) c.selected = src.selected || (src.known ? [...c.correct] : null);
      });
      this.diffProgress(s);
      done++;
    }
    const left = loadLocal();
    left.sets = left.sets.filter((s) => s.sample);
    if (!left.sets.length) left.sets.push(sampleSet());
    left.current = left.sets[0].id;
    try { localStorage.setItem(LS, JSON.stringify(left)); } catch { /* ignore */ }
    this.localSets = [];
    this.flush();
    this.bump();
    return done;
  }

  dismissLocal() { this.localSets = []; this.bump(); }
}

/**
 * Store based on the sign-in state: a new store is created when the account changes / on sign-in / sign-out.
 * Returns null while initializing.
 */
export function useFlashStore(auth) {
  const [userId, setUserId] = useState(() => auth.user?.id || null);
  useEffect(() => auth.subscribe(() => setUserId(auth.user?.id || null)), [auth]);
  const [, bump] = useReducer((x) => x + 1, 0);
  const [ctrl, setCtrl] = useState(null);
  useEffect(() => {
    const c = userId ? new ServerStore(auth, bump) : new LocalStore(bump);
    setCtrl(c);
    c.start();
    return () => c.dispose();
  }, [auth, userId]);
  return ctrl && ctrl.userId === userId ? ctrl : null;
}
