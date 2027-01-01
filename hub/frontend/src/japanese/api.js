// Calls to the japanese service (japanese/backend, /japanese/api/** through the gateway) and the lesson progress store.
//
// Media: lesson files live on R2 (library/japanese/), the bucket is private. Signed-in users ask the service for
// presigned links (POST api/library/sign) and use them directly in fetch / <audio> / <img>.
// npm run dev: files come straight from japanese/data/ (no sign-in needed).
//
// Progress, per course (choukai = Nghe hiểu, dokkai = Đọc hiểu): localStorage first (works offline / signed out), then
// sent to the account:
//   jp-<course>-<lesson>  { <section>: { picks, checked, ok, all, at } }   at = time of the last change (ms)
//   jp-<course>-queue     ["<lesson>-<section>", ...]                       not sent yet
//   jp-<course>-owner     id of the account the local data belongs to
// Changes are sent ~2 s after the last one and when leaving the tab. On sign-in the account's progress is merged in:
// for each exercise the newer side (at) wins.
import { authFetch, readAuth } from '../shared/auth.js';
import { answerPicks, completionOnly, gradeLocal, progressPicks, savedProgress } from './answers.js';

const DEV = import.meta.env.DEV;

/* ---------------- media ---------------- */

const LINK_TTL = 50 * 60_000;   // the service's links stay valid at least 1 hour
const links = new Map();        // path -> { url, exp }
const editedDevLessons = new Map();

/** { path: url } for files under library/japanese/ (e.g. "choukai/26/A-01.mp3"). */
export async function media(paths) {
  if (DEV) return Object.fromEntries(paths.map((p) => [p, 'data/' + p]));
  const now = Date.now();
  const missing = paths.filter((p) => !(links.get(p)?.exp > now));
  for (let i = 0; i < missing.length; i += 100) {
    const resp = await authFetch('api/library/sign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paths: missing.slice(i, i + 100) }),
    });
    if (!resp.ok) throw new Error(String(resp.status));
    const { urls } = await resp.json();
    for (const [p, url] of Object.entries(urls)) links.set(p, { url, exp: now + LINK_TTL });
  }
  return Object.fromEntries(paths.map((p) => [p, links.get(p)?.url]));
}

export async function mediaJson(path) {
  if (DEV && editedDevLessons.has(path)) return editedDevLessons.get(path);
  const url = (await media([path]))[path];
  const resp = await fetch(url, path.endsWith('/lesson.json') ? { cache: 'no-cache' } : undefined);
  if (!resp.ok) throw new Error(String(resp.status));
  return resp.json();
}

export async function editLesson(course, id, draft) {
  const resp = await authFetch(`api/library/edit/${course}/${encodeURIComponent(id)}`, draft && {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft),
  });
  const data = await resp.json().catch(() => null);
  if (!resp.ok || !data) {
    throw new Error(resp.status === 401 || resp.status === 403
      ? 'Bạn cần đăng nhập bằng tài khoản admin.'
      : data?.message || `Không truy cập được trình sửa bài (lỗi ${resp.status}).`);
  }
  if (DEV && draft) editedDevLessons.set(`${course}/${id}/lesson.json`, data);
  return data;
}

async function postGrade(path, data, missingMessage) {
  const resp = await authFetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!resp.ok) {
    const msg = await resp.json().then((j) => j?.message).catch(() => '');
    throw new Error((resp.status === 404 && missingMessage) || msg || `Không chấm được (lỗi ${resp.status}).`);
  }
  return resp.json();
}

export function gradeWorkbookItem(lesson, section, label, picks) {
  return postGrade(`api/grade/bunkei/${encodeURIComponent(lesson)}/${section}/items/${encodeURIComponent(label)}`, { picks });
}

const read = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

/**
 * The progress store, grading, history and line times of one course ("choukai", "dokkai"): same service API, the
 * course is part of every path (api/progress/<course>/…, api/grade/<course>/…) and of the localStorage keys.
 */
function makeCourse(COURSE) {
  const PREFIX = `jp-${COURSE}-`;
  /* ---------------- progress ---------------- */

  const KEY = (lesson) => `${PREFIX}${lesson}`;
  const QUEUE = `${PREFIX}queue`;
  const OWNER = `${PREFIX}owner`;
  const EVENT = `jp-progress-${COURSE}`;
  const NOT_LESSON = new Set([QUEUE, OWNER, `${PREFIX}player`]);

  const emit = () => window.dispatchEvent(new Event(EVENT));

  /** Calls fn whenever the stored progress changes (merge from the account, another tab). */
  function onProgress(fn) {
    const storage = (e) => { if (e.key === null || e.key?.startsWith(PREFIX)) fn(); };
    window.addEventListener(EVENT, fn);
    window.addEventListener('storage', storage);
    return () => { window.removeEventListener(EVENT, fn); window.removeEventListener('storage', storage); };
  }

  /** { <section>: { picks, checked, ok, all, at } } of one lesson. */
  const loadLesson = (lesson) => read(KEY(lesson), {});

  /** Saves one exercise here and queues it for the account. */
  function saveSection(lesson, section, state, { at, quiet = false } = {}) {
    if (completionOnly(state.picks)) return;
    const saved = loadLesson(lesson);
    at ??= Math.max(Date.now(), (saved[section]?.at ?? 0) + 1);
    state = { ...state, picks: answerPicks(state.picks) };
    write(KEY(lesson), { ...saved, [section]: { ...state, at } });
    enqueue(`${lesson}-${section}`);
    if (!quiet) emit();
  }

  function enqueue(key) {
    const q = read(QUEUE, []);
    if (!q.includes(key)) write(QUEUE, [...q, key]);
    schedule();
  }

  let timer = null;
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => flush(), 2000);
  }

  const body = (st) => JSON.stringify({
    picks: progressPicks(st.picks, st.completed),
    // a check saved before scores were kept: sent as not checked (the next check stores the score)
    checked: !!st.checked && st.ok != null,
    ok: st.ok ?? null,
    all: st.all ?? null,
    at: st.at || Date.now(),
  });

  let flushing = null;
  /** Sends the queued exercises (signed in only). keepalive: the tab is closing. */
  function flush(keepalive = false) {
    if (!readAuth() || !ownedBySignedIn()) return Promise.resolve();
    if (flushing && !keepalive) return flushing;
    const run = (async () => {
      for (const key of read(QUEUE, [])) {
        const cut = key.lastIndexOf('-');
        const lesson = key.slice(0, cut), section = key.slice(cut + 1);
        const st = loadLesson(lesson)[section];
        if (completionOnly(st?.picks)) {
          write(QUEUE, read(QUEUE, []).filter((k) => k !== key));
          continue;
        }
        let resp;
        try {
          resp = st && await authFetch(`api/progress/${COURSE}/${lesson}/${section}`, {
            method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: body(st), keepalive,
          });
        } catch {
          return;   // offline: try again later
        }
        if (resp && (resp.status === 401 || resp.status >= 500)) return;
        if (st && loadLesson(lesson)[section]?.at !== st.at) {
          schedule();
          continue;
        }
        write(QUEUE, read(QUEUE, []).filter((k) => k !== key));
      }
    })();
    if (keepalive) return run;
    flushing = run.finally(() => { flushing = null; });
    return flushing;
  }

  const ownedBySignedIn = () => {
    const owner = read(OWNER, null);
    return !owner || owner === readAuth()?.user?.id;
  };

  function lessonKeys() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREFIX) && /^[A-Za-z0-9_]+$/.test(k.slice(PREFIX.length)) && !NOT_LESSON.has(k)) out.push(k);
    }
    return out;
  }

  /**
   * Signed in: merges the account's progress with this browser's (newer wins), then sends what only this browser has.
   * Another account's local data is dropped first; progress made while signed out joins the account.
   */
  async function syncProgress() {
    const user = readAuth()?.user;
    if (!user) return;
    const owner = read(OWNER, null);
    if (owner && owner !== user.id) {
      lessonKeys().forEach((k) => localStorage.removeItem(k));
      write(QUEUE, []);
    }
    write(OWNER, user.id);

    const resp = await authFetch(`api/progress/${COURSE}`);
    if (!resp.ok) return;
    const rows = await resp.json();
    const seen = new Set();
    const lessons = {};
    const get = (l) => (lessons[l] ??= loadLesson(l));
    for (const r of rows) {
      const mine = get(r.lesson)[r.section];
      seen.add(`${r.lesson}-${r.section}`);
      if (!mine || (mine.at || 0) < r.at) {
        lessons[r.lesson][r.section] = { ...savedProgress(r.picks), checked: r.checked, ok: r.ok, all: r.all, at: r.at };
      } else if (mine.at > r.at) {
        enqueue(`${r.lesson}-${r.section}`);
      }
    }
    for (const k of lessonKeys()) {
      const lesson = k.slice(PREFIX.length);
      for (const section of Object.keys(get(lesson))) {
        if (!seen.has(`${lesson}-${section}`)) enqueue(`${lesson}-${section}`);
      }
    }
    for (const [l, v] of Object.entries(lessons)) write(KEY(l), v);
    emit();
    await flush();
  }

  /**
   * Grades an exercise on the server (lesson.json on R2 has no answers): { ok, all, items } where items[i] is null for an
   * example, else one { right, answer } per field (null = not graded; answer = the option, or the book's text).
   * record: a press of "Kiểm tra" (added to the history); false to get the marks again (e.g. synced from another device).
   * npm run dev has no service: graded here from the full local lesson.json (answers.js, same rules as the server).
   */
  async function grade(lesson, sec, picks, record) {
    if (DEV && COURSE !== 'bunkei') return gradeLocal(sec, picks);
    return postGrade(`api/grade/${COURSE}/${lesson}/${sec.no}`, { picks: answerPicks(picks), record },
      'Bài này chưa có đáp án trên máy chủ.');
  }

  /** History of one exercise, newest first: [{ id, ok, all, createdAt }]. */
  async function attempts(lesson, section) {
    if (!readAuth()) return [];
    const resp = await authFetch(`api/progress/${COURSE}/${lesson}/${section}/attempts`);
    return resp.ok ? resp.json() : [];
  }


  /* ---------------- line times fixed by admins ---------------- */
  // GET/PUT api/timing/<course>/<lesson>[/<section>] (japanese service; saving is ADMIN only): the only copy of the line
  // times (lesson.json on R2 has none). npm run dev has no service: the local lesson.json still has its times, and edits
  // are kept in this browser's localStorage, to try the editor.

  const DEV_TIMING = (lesson) => (COURSE === 'choukai' ? `jp-timing-dev-${lesson}` : `jp-timing-dev-${COURSE}-${lesson}`);

  /** { <section>: { <line index>: [start, end] } } of one lesson; {} when there is none or it cannot be read. */
  async function loadTiming(lesson) {
    if (DEV) return read(DEV_TIMING(lesson), {});
    try {
      const resp = await authFetch(`api/timing/${COURSE}/${lesson}`);
      if (!resp.ok) return {};
      return Object.fromEntries((await resp.json()).map((t) => [t.section, t.lines]));
    } catch {
      return {};
    }
  }

  /** Replaces every line time of one exercise. Throws with the service's message. */
  async function saveTiming(lesson, section, lines) {
    if (DEV) {
      const all = read(DEV_TIMING(lesson), {});
      if (Object.keys(lines).length) all[section] = lines; else delete all[section];
      write(DEV_TIMING(lesson), all);
      return;
    }
    const resp = await authFetch(`api/timing/${COURSE}/${lesson}/${section}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lines }),
    });
    if (!resp.ok) {
      const msg = await resp.json().then((j) => j.message).catch(() => '');
      throw new Error(resp.status === 403 ? 'Chỉ admin mới lưu được.' : msg || `Lỗi ${resp.status}`);
    }
  }

  if (typeof window !== 'undefined') {
    // Leaving the tab: send what is left right away
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(true); });
  }
  return { name: COURSE, onProgress, loadLesson, saveSection, flush, syncProgress, grade, attempts, loadTiming, saveTiming };
}

const courses = new Map();
/** One object per course (made once). */
export const course = (name) => courses.get(name) || courses.set(name, makeCourse(name)).get(name);

// Nghe hiểu (Choukai.jsx) uses these directly
export const { onProgress, loadLesson, saveSection, flush, syncProgress, grade, attempts, loadTiming, saveTiming } = course('choukai');
