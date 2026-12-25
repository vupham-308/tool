import { useEffect, useReducer, useState } from 'react';
import { createApi, createCollectionApi, createSubsetApi } from '../api.js';
import { gradeChoice, isChoice, cardProblem, newFlashcard, uid } from './utils.js';

/*
 * "Edit in place then commit()" data store: views mutate card / set objects then call commit() to re-render and save.
 * Sign-in is required: sets + progress live on the server (/api/sets). commit() compares with the last sync:
 *       set content changed -> marked "Chưa lưu"; sent only when the user presses "Lưu" / Ctrl+S (save(): one PATCH of
 *                              the changed cards with version; 409 = edited elsewhere -> reload). Closing the page warns first;
 *       known / selected    -> added to the "pending" queue (localStorage, survives reloads / connection drops),
 *                              sent in batches every 5 seconds (only when there are new answers;
 *                              after a failed send it waits longer), at 50 answers, or when leaving the tab (fetch keepalive).
 */

const LS = 'study-quiz.v1';
const PENDING = 'study-quiz.pending.v1';
const CURRENT = 'study-quiz.current.';

// Versions before the rename stored data under "theontap.*": move it once so sets saved by guests can still be uploaded.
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
const FLUSH_EVERY = 7_000;
const FLUSH_AT = 50;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const mkCards = (pairs) => pairs.map(([k, a]) => newFlashcard(k, a));

export const canEdit = (set) => !!set && (set.role === 'OWNER' || set.role === 'EDITOR');
export const isOwner = (set) => !!set && set.role === 'OWNER';

/* ---------------- conversion to / from the server ---------------- */

function fromServer(q, p, flagged = false) {
  const c = {
    key: q.id, id: q.id, type: q.type, k: q.prompt || '', a: q.answer || '', img: q.image || '', explain: q.explain || '', theory: q.theory || '',
    options: q.options || [], correct: q.correct || [], multi: !!q.multi, known: !!p?.isCorrect, selected: p?.selected || null,
    flagged, answered: !!p, answeredAt: p?.answeredAt || null,
  };
  if (!isChoice(c)) { delete c.options; delete c.correct; delete c.multi; }
  return c;
}

function toServer(c) {
  const base = { id: UUID.test(c.id) ? c.id : null, prompt: String(c.k).trim(), explain: String(c.explain || '').trim() || null,
    theory: String(c.theory || '').trim() || null, image: String(c.img || '').trim() || null };
  return isChoice(c)
    ? { ...base, type: 'CHOICE', options: c.options.map((o) => ({ id: o.id, text: String(o.text).trim() })), correct: c.correct, multi: !!c.multi }
    : { ...base, type: 'FLASHCARD', answer: String(c.a).trim() };
}

/** What is saved of one card (not its id or progress). */
export const cardKey = (c) => JSON.stringify(isChoice(c)
  ? ['C', c.k, c.options, c.correct, !!c.multi, c.explain || '', c.theory || '', c.img || '']
  : ['F', c.k, c.a, c.explain || '', c.theory || '', c.img || '']);
const contentKey = (name, cards) => JSON.stringify([name, cards.map((c) => [c.id, cardKey(c)])]);

/** The set as last saved, to send only what changed: { name, ids (in order), keys: id -> cardKey }. */
export const baseOf = (name, cards, keys = cards.map(cardKey)) => ({
  name, ids: cards.map((c) => c.id), keys: new Map(cards.map((c, i) => [c.id, keys[i]])),
});

/**
 * Body of PATCH /api/sets/{id} for cards compared with base: new and edited cards with their position, ids removed,
 * and the whole order only when cards were moved. null = cannot be told apart (send the whole set instead).
 */
export function patchBody(base, name, cards, keys) {
  const changed = [];
  const refs = [];
  const seen = new Set();
  for (let i = 0; i < cards.length; i++) {
    const c = cards[i];
    const real = UUID.test(c.id);
    const ref = String(c.id || c.key || 'new-' + i);
    if (seen.has(ref) || (real && !base.keys.has(c.id))) return null;
    seen.add(ref);
    refs.push(ref);
    if (!real) changed.push({ ref, position: i, question: toServer(c) });
    else if (base.keys.get(c.id) !== keys[i]) changed.push({ position: i, question: toServer(c) });
  }
  const deleted = base.ids.filter((id) => !seen.has(id));
  const before = base.ids.filter((id) => seen.has(id));
  const after = refs.filter((r) => base.keys.has(r));
  const moved = after.some((id, i) => id !== before[i]);
  return { name, changed, deleted, ...(moved ? { order: refs } : {}) };
}
const progKey = (c) => JSON.stringify([!!c.known, c.selected || null]);
const BLANK = progKey({ known: false, selected: null });

/** Local set -> list of questions to send to the server (invalid ones are dropped). */
const uploadable = (cards) => cards.filter((c, i) => !cardProblem(c, i)).map(toServer);

/** Sets left in this browser by the old guest mode (before sign-in was required), offered for upload. */
function loadLocalSets() {
  let store = null;
  try { store = JSON.parse(localStorage.getItem(LS) || 'null'); } catch { store = null; }
  const sets = Array.isArray(store?.sets) ? store.sets : [];
  return sets.filter((s) => !s.sample && Array.isArray(s.cards) && s.cards.length).map((s) => {
    for (const c of s.cards) { c.key = c.key || c.id; c.type = c.type || 'FLASHCARD'; }
    return s;
  });
}

const readPending = () => { try { return JSON.parse(localStorage.getItem(PENDING) || '[]'); } catch { return []; } };
const writePending = (list) => { try { localStorage.setItem(PENDING, JSON.stringify(list)); } catch { /* out of space / blocked */ } };

/* ---------------- signed in ---------------- */

class ServerStore {
  constructor(auth, bump) {
    this.mode = 'server';
    this.auth = auth;
    this.userId = auth.user.id;
    this.api = createApi(auth);
    this.groupApi = createCollectionApi(auth);
    this.subApi = createSubsetApi(auth);
    // Subsets: id -> loaded subset (a read-only set-like object: { subset: true, parentId, cards… });
    // subLists: parent id -> the caller's subsets of it (summaries)
    this.subs = new Map();
    this.subLists = new Map();
    this.bump = () => { if (!this.disposed) bump(); };
    // collections: groups of sets ({ id, name, kind, role, ownerEmail, setIds })
    this.store = { sets: [], current: null, collections: [] };
    this.ready = false;
    this.error = null;
    this.saving = { state: 'saved', msg: '' };   // saved | dirty | saving | invalid | error
    this.contentSnap = new Map();                // setId -> content at the last save
    this.base = new Map();                       // setId -> baseOf() at the last save (what PATCH compares with)
    this.cardSnap = new WeakMap();               // card -> known/selected at the last sync
    this.saveTimer = null;
    this.inFlight = false;
    this.pending = readPending();
    this.resettingProgress = new Set();
    this.onToast = () => {};
    // Sets saved on this device (while signed out), offered for upload to the account
    this.localSets = loadLocalSets();
    // Leaving the tab only sends study progress; set content is saved with the "Lưu" button
    this.onHide = () => { if (document.visibilityState === 'hidden') this.flush(true); };
    this.onPageHide = () => this.flush(true);
    // Closing / reloading the page with unsaved edits: the browser asks for confirmation
    this.onBeforeUnload = (e) => { if (this.hasUnsaved()) { e.preventDefault(); e.returnValue = ''; } };
  }

  async start() {
    document.addEventListener('visibilitychange', this.onHide);
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('beforeunload', this.onBeforeUnload);
    this.interval = setInterval(() => this.tick(), FLUSH_EVERY);
    await this.reloadList();
    this.flush();
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.interval);
    clearTimeout(this.saveTimer);
    document.removeEventListener('visibilitychange', this.onHide);
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('beforeunload', this.onBeforeUnload);
  }

  get cur() { return this.store.sets.find((s) => s.id === this.store.current) || null; }

  /* ---------- loading data ---------- */

  async reloadList() {
    let list;
    try {
      // Groups are optional: an older server without /api/collections just shows no groups
      const [sets, groups] = await Promise.all([this.api.listSets(), this.groupApi.list().catch(() => null)]);
      list = sets;
      if (groups) this.store.collections = groups;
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
      s.kind = x.kind || 'FLASHCARD';
      s.ownerEmail = x.ownerEmail;
      s.questionCount = x.questionCount;
      s.correctCount = x.correctCount;
      s.answeredCount = x.answeredCount || 0;
      s.updatedAt = x.updatedAt;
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

  /** Loads every set of the list that is not loaded yet (studying a whole group). */
  async loadMany(ids) {
    await Promise.all(ids.map((id) => {
      const s = this.store.sets.find((x) => x.id === id);
      return s && !s.loaded ? this.load(id) : null;
    }));
  }

  /** Answers given while studying a group: progress goes to each card's own set. */
  commitProgress(sets) {
    for (const s of sets) if (s?.loaded) this.diffProgress(s);
    this.bump();
  }

  /* ---------- groups ---------- */

  async createCollection(name, kind) {
    const g = await this.groupApi.create(name, kind);
    this.store.collections = [g, ...this.store.collections];
    this.bump();
    return g;
  }

  async renameCollection(g, name) {
    Object.assign(g, await this.groupApi.rename(g.id, name));
    this.bump();
  }

  async setCollectionSets(g, setIds) {
    Object.assign(g, await this.groupApi.setSets(g.id, setIds));
    this.bump();
  }

  async deleteCollection(g) {
    await this.groupApi.remove(g.id);
    this.store.collections = this.store.collections.filter((x) => x.id !== g.id);
    this.bump();
  }

  /** Leaves a group shared with me: its sets may disappear from the list, so reload it. */
  async leaveCollection(g) {
    await this.groupApi.leave(g.id);
    this.store.collections = this.store.collections.filter((x) => x.id !== g.id);
    await this.reloadList();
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
      s.kind = d.kind || s.kind || 'FLASHCARD';
      s.ownerEmail = d.ownerEmail;
      s.version = d.version;
      const flags = new Set(d.flags || []);
      s.cards = d.questions.map((q) => fromServer(q, d.progress[q.id], flags.has(q.id)));
      this.applyPending(s);
      s.cards.forEach((c) => this.cardSnap.set(c, progKey(c)));
      this.contentSnap.set(s.id, contentKey(s.name, s.cards));
      this.base.set(s.id, baseOf(s.name, s.cards));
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
    // Unsaved edits of the previous set stay in memory (shown again as "Chưa lưu" when coming back)
    this.store.current = id;
    try { localStorage.setItem(CURRENT + this.userId, id); } catch { /* ignore */ }
    this.saving = { state: 'saved', msg: '' };
    const s = this.cur;
    if (s?.loaded) this.diffContent(s);
    this.bump();
    if (s && !s.loaded) await this.load(id);
  }

  /** True when a set has edits not sent to the server yet (warns before leaving the page). */
  hasUnsaved() {
    return this.store.sets.some((s) => s.loaded && canEdit(s) && contentKey(s.name, s.cards) !== this.contentSnap.get(s.id));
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

  /**
   * Compares the set with the last save and updates the save state. Nothing is sent here: content is saved only
   * when the user presses "Lưu" (save()), so editing does not call the API on every keystroke.
   */
  diffContent(s) {
    if (!canEdit(s)) return;
    if (contentKey(s.name, s.cards) === this.contentSnap.get(s.id)) {
      if (this.saving.state !== 'saving' && this.saving.state !== 'error') this.saving = { state: 'saved', msg: '' };
      return;
    }
    if (this.saving.state === 'saving') return;
    const problem = s.cards.map(cardProblem).find(Boolean);
    this.saving = problem ? { state: 'invalid', msg: problem } : { state: 'dirty', msg: '' };
  }

  /** "Lưu" button / Ctrl+S: sends the edits of the current set (one request) if it has valid unsaved edits. */
  save() {
    const s = this.cur;
    if (!s?.loaded || !canEdit(s) || this.inFlight) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.diffContent(s);
    if (this.saving.state === 'dirty' || this.saving.state === 'error') this.saveSet(s);
    else this.bump();
  }

  async saveSet(s) {
    this.saveTimer = null;
    if (this.inFlight) { this.again = s; return; }
    const sent = s.cards.slice();
    const copies = sent.map((c) => ({ ...c }));
    const keys = sent.map(cardKey);   // what is being saved (the cards may be edited again meanwhile)
    const name = s.name;
    const title = name.trim() || 'Bộ thẻ chưa đặt tên';
    this.inFlight = true;
    this.saving = { state: 'saving', msg: '' };
    this.bump();
    try {
      // Only what changed (a big set is slow to send whole); the whole set when the changes cannot be told apart
      const base = this.base.get(s.id);
      const patch = base && patchBody(base, title, sent, keys);
      if (patch) {
        const d = await this.api.patchSet(s.id, { version: s.version, ...patch });
        s.version = d.version;
        s.updatedAt = d.updatedAt || new Date().toISOString();
        const ids = new Map((d.created || []).map((x) => [x.ref, x.id]));
        sent.forEach((c, i) => {
          const id = ids.get(String(c.id || c.key || 'new-' + i));
          if (id && !UUID.test(c.id)) { c.id = id; copies[i].id = id; }
        });
      } else {
        const d = await this.api.updateSet(s.id, s.version, title, sent.map(toServer));
        s.version = d.version;
        s.updatedAt = d.updatedAt || new Date().toISOString();
        d.questions.forEach((q, i) => { if (sent[i]) { sent[i].id = q.id; copies[i].id = q.id; } });
      }
      this.contentSnap.set(s.id, contentKey(name, copies));
      this.base.set(s.id, baseOf(title, copies, keys));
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
      this.enqueue(s.id, c, !!s.subset);
    }
  }

  enqueue(setId, c, sub = false) {
    const e = { userId: this.userId, setId, questionId: c.id, answeredAt: new Date().toISOString() };
    if (sub) e.sub = true;   // progress of a subset (sent to /api/subsets)
    c.answered = true;
    c.answeredAt = e.answeredAt;
    if (isChoice(c)) e.selected = c.selected || (c.known ? [...c.correct] : []);
    else e.isCorrect = !!c.known;
    this.pending = this.pending.filter((x) => !(x.userId === e.userId && x.setId === setId && x.questionId === c.id));
    this.pending.push(e);
    writePending(this.pending);
    this.fresh = true;   // a new answer: the next tick sends, even while waiting after a failed send
    if (this.pending.filter((x) => x.userId === this.userId).length >= FLUSH_AT) this.flush();
  }

  /**
   * Every FLUSH_EVERY: send only if there is something to send, and only if a new answer came in since the last
   * try or the wait after a failed send (7 s, 14 s, 28 s, 56 s, then 60 s) is over. No answers = no request.
   */
  tick() {
    if (!this.pending.some((e) => e.userId === this.userId)) return;
    if (!this.fresh && Date.now() < (this.retryAt || 0)) return;
    this.flush();
  }

  applyPending(s) {
    for (const e of this.pending) {
      if (e.userId !== this.userId || e.setId !== s.id || !!e.sub !== !!s.subset) continue;
      const c = s.cards.find((x) => x.id === e.questionId);
      if (!c) continue;
      if (isChoice(c)) { c.selected = e.selected || []; c.known = gradeChoice(c, c.selected); }
      else c.known = !!e.isCorrect;
      c.answered = true;
      c.answeredAt = e.answeredAt;
    }
  }

  /** Send the pending progress. keepalive: when leaving the tab (the browser still sends while the page closes). */
  flush(keepalive = false) {
    if (this.flushing && !keepalive) return this.flushing;
    const mine = this.pending.filter((e) => e.userId === this.userId && !this.resettingProgress.has(e.setId));
    if (!mine.length) return this.flushing;
    const sending = this.sendProgress(mine, keepalive);
    const flush = Promise.all([this.flushing, sending]).finally(() => {
      if (this.flushing === flush) this.flushing = null;
    });
    this.flushing = flush;
    return flush;
  }

  async sendProgress(mine, keepalive) {
    this.fresh = false;
    let failed = false;
    const bySet = new Map();
    mine.forEach((e) => { const k = (e.sub ? 's:' : '') + e.setId; bySet.set(k, [...(bySet.get(k) || []), e]); });
    try {
      for (const list of bySet.values()) {
        const body = list.map(({ questionId, selected, isCorrect, answeredAt }) => ({ questionId, selected, isCorrect, answeredAt }));
        try {
          await (list[0].sub ? this.subApi : this.api).saveProgress(list[0].setId, body, keepalive);
          this.removePending(list);
        } catch (e) {
          if (e.status === 404 || e.status === 400) this.removePending(list);   // set gone / invalid data: drop it
          else failed = true;                                                  // offline / server error: kept, retried later
        }
      }
    } finally {
      // Wait longer after each failed send in a row, so being offline does not mean a request every 7 s
      this.failures = failed ? (this.failures || 0) + 1 : 0;
      this.retryAt = failed ? Date.now() + Math.min(60_000, FLUSH_EVERY * 2 ** (this.failures - 1)) : 0;
    }
  }

  removePending(list) {
    const done = new Set(list);
    this.pending = this.pending.filter((e) => !done.has(e));
    writePending(this.pending);
  }

  /* ---------- actions ---------- */

  /** kind: 'FLASHCARD' | 'QUIZ' (fixed after creation). */
  async createSet(name, cards, { select = true, kind = 'FLASHCARD' } = {}) {
    const d = await this.api.createSet(name, uploadable(cards), kind);
    const s = { id: d.id, name: d.name, kind: d.kind || kind, role: d.role, ownerEmail: d.ownerEmail, version: d.version, loaded: true, cards: [] };
    s.cards = d.questions.map((q) => fromServer(q, null));
    s.cards.forEach((c) => this.cardSnap.set(c, progKey(c)));
    this.contentSnap.set(s.id, contentKey(s.name, s.cards));
    this.base.set(s.id, baseOf(s.name, s.cards));
    this.store.sets.unshift(s);
    if (select) {
      this.store.current = s.id;
      try { localStorage.setItem(CURRENT + this.userId, s.id); } catch { /* ignore */ }
      this.saving = { state: 'saved', msg: '' };
    }
    this.bump();
    return s;
  }

  createEmptySet(kind = 'FLASHCARD') { return this.createSet(kind === 'QUIZ' ? 'Bộ câu hỏi mới' : 'Bộ thẻ mới', [], { kind }); }

  async deleteSet(set) {
    await this.api.deleteSet(set.id);
    this.drop(set);
  }

  async leaveSet(set) {
    await this.api.leaveSet(set.id);
    this.drop(set);
  }

  /**
   * Flag / unflag a question for oneself (any role, kept when progress is reset). Sent right away, not with "Lưu".
   * Works for cards of any loaded set (group study mixes cards of several sets).
   */
  async toggleFlag(c) {
    const s = this.store.sets.find((x) => x.loaded && x.cards.includes(c))
      || [...this.subs.values()].find((x) => x.loaded && x.cards.includes(c));
    if (!s) return;
    if (!UUID.test(c.id)) { this.onToast('Bấm Lưu bộ trước khi gắn cờ câu vừa thêm.'); return; }
    const on = !c.flagged;
    c.flagged = on;
    this.bump();
    const api = this.apiFor(s);
    try {
      await (on ? api.flag(s.id, c.id) : api.unflag(s.id, c.id));
    } catch (e) {
      c.flagged = !on;
      this.bump();
      this.onToast(e.message);
    }
  }

  /** Progress / history / flag calls of a set or of a subset (same method names). */
  apiFor(set) { return set?.subset ? this.subApi : this.api; }

  /* ---------- subsets ---------- */

  /** The caller's subsets of a parent set (summaries), kept in subLists. */
  async loadSubsets(parentId) {
    const list = await this.subApi.list(parentId);
    this.subLists.set(parentId, list);
    this.bump();
    return list;
  }

  /** Loads (or reloads) a subset: the parent's questions under the subset's item ids, its own progress and flags. */
  async loadSubset(id) {
    const old = this.subs.get(id);
    const s = old || { id, subset: true, loaded: false, cards: [] };
    s.loading = true;
    s.loadError = null;
    this.subs.set(id, s);
    this.bump();
    try {
      this.fillSubset(s, await this.subApi.get(id));
    } catch (e) {
      s.loadError = e.status === 404 ? 'Bộ con không còn (bộ cha đã bị xoá hoặc bạn không còn quyền xem).' : e.message;
      s.gone = e.status === 404;
    } finally {
      s.loading = false;
      this.bump();
    }
    return s;
  }

  fillSubset(s, d) {
    const flags = new Set(d.flags || []);
    s.name = d.name;
    s.parentId = d.parentId;
    s.parentName = d.parentName;
    s.kind = d.kind || 'FLASHCARD';
    s.role = 'VIEWER';   // content comes from the parent: never edited here
    s.sources = d.sources || {};
    s.cards = d.questions.map((q) => fromServer(q, d.progress[q.id], flags.has(q.id)));
    this.applyPending(s);
    s.cards.forEach((c) => this.cardSnap.set(c, progKey(c)));
    s.loaded = true;
    this.subs.set(s.id, s);
  }

  async createSubset(parentId, name, questionIds) {
    const d = await this.subApi.create(parentId, name, questionIds);
    const s = { id: d.id, subset: true, cards: [] };
    this.fillSubset(s, d);
    await this.loadSubsets(parentId).catch(() => {});
    return s;
  }

  /** New name / question list: questions kept keep their progress and flags in the subset. */
  async updateSubset(s, name, questionIds) {
    await this.flush();
    this.fillSubset(s, await this.subApi.update(s.id, name, questionIds));
    this.loadSubsets(s.parentId).catch(() => {});
    this.bump();
  }

  async deleteSubset(s) {
    await this.subApi.remove(s.id);
    this.subs.delete(s.id);
    this.pending = this.pending.filter((e) => !(e.sub && e.setId === s.id));
    writePending(this.pending);
    await this.loadSubsets(s.parentId).catch(() => {});
  }

  /** Reset progress: the server saves the current round to history (save = false: it is just deleted) and starts a new one. */
  async resetProgress(set, save = true) {
    const belongsToSet = (e) => e.userId === this.userId && e.setId === set.id && !!e.sub === !!set.subset;
    while (this.flushing) await this.flushing;
    if (save && this.pending.some(belongsToSet)) {
      await this.flush();
      while (this.flushing) await this.flushing;
      if (this.pending.some(belongsToSet)) {
        throw new Error('Chưa đồng bộ được các câu đã trả lời. Vui lòng thử lưu lại.');
      }
    }
    if (this.resettingProgress.has(set.id)) throw new Error('Tiến độ đang được đặt lại.');
    this.resettingProgress.add(set.id);
    try {
      await this.apiFor(set).resetProgress(set.id, save);
      this.removePending(this.pending.filter(belongsToSet));
      set.cards.forEach((c) => { c.known = false; c.selected = null; c.answered = false; c.answeredAt = null; this.cardSnap.set(c, progKey(c)); });
      try { localStorage.removeItem('study-quiz.learn:' + set.id); } catch { /* ignore */ }   // the quiz round kept in this browser
      this.bump();
    } finally {
      this.resettingProgress.delete(set.id);
    }
  }

  /** "Thay tiến độ hiện tại bằng lượt này": the server keeps the current round in history, then that round's answers become current. */
  async restoreRound(set, roundId) {
    await this.flush();
    const p = await this.apiFor(set).restoreRound(set.id, roundId);
    this.pending = this.pending.filter((e) => !(e.userId === this.userId && e.setId === set.id));
    writePending(this.pending);
    set.cards.forEach((c) => {
      const x = p[c.id];
      c.known = !!x?.isCorrect; c.selected = x?.selected || null; c.answered = !!x; c.answeredAt = x?.answeredAt || null;
      this.cardSnap.set(c, progKey(c));
    });
    try { localStorage.removeItem('study-quiz.learn:' + set.id); } catch { /* ignore */ }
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
    try { localStorage.removeItem(LS); } catch { /* ignore */ }
    this.localSets = [];
    this.flush();
    this.bump();
    return done;
  }

  dismissLocal() { this.localSets = []; this.bump(); }
}

/** Placeholder while signed out: the UI shows the sign-in screen. */
const SIGNED_OUT = { mode: 'signedOut', userId: null, ready: true, onToast: () => {} };

/**
 * Store of the signed-in account: a new store is created when the account changes / on sign-in.
 * Returns SIGNED_OUT when nobody is signed in, null while initializing.
 */
export function useFlashStore(auth) {
  const [userId, setUserId] = useState(() => auth.user?.id || null);
  useEffect(() => auth.subscribe(() => setUserId(auth.user?.id || null)), [auth]);
  const [, bump] = useReducer((x) => x + 1, 0);
  const [ctrl, setCtrl] = useState(null);
  useEffect(() => {
    if (!userId) { setCtrl(SIGNED_OUT); return undefined; }
    const c = new ServerStore(auth, bump);
    setCtrl(c);
    c.start();
    return () => c.dispose();
  }, [auth, userId]);
  if (!userId) return SIGNED_OUT;
  return ctrl && ctrl.userId === userId ? ctrl : null;
}
