export const uid = () => Math.random().toString(36).slice(2, 10);

export const shuffle = (arr) => {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Where a question answered wrong goes back in the queue (queue[0] = the question on screen).
 * It is asked again only after at least half of the questions still not answered (rounded up): with 100 left, at
 * least 50 come first. Shuffled: a random place from there to the end; in order: at the end.
 * isAnswered(key): whether a queued question was already answered (a retry waiting), not counted in the half.
 */
export function retryIndex(queue, isAnswered = () => false, shuffled = true, rand = Math.random) {
  const rest = queue.slice(1);
  const fresh = rest.filter((k) => !isAnswered(k)).length;
  const need = Math.ceil(fresh / 2);
  let min = queue.length;            // nothing left to wait for: at the end
  let seen = 0;
  for (let i = 0; need && i < rest.length; i++) {
    if (!isAnswered(rest[i]) && ++seen === need) { min = i + 2; break; }   // queue index right after that question
  }
  if (!shuffled) return queue.length;
  return min + Math.floor(rand() * (queue.length - min + 1));
}

export const norm = (s) =>
  String(s).normalize('NFC').toLowerCase()
    .replace(/[“”"'‘’`]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s.,;:!?…]+$/g, '')
    .trim();

export const noMarks = (s) => norm(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');

export const sizeClass = (t) => {
  const n = String(t).length;
  return n <= 24 ? 'sz-xl' : n <= 80 ? 'sz-lg' : n <= 220 ? 'sz-md' : 'sz-sm';
};

/** Clock for a running timer: "4:05", "1:02:09" from one hour. */
export const fmtTime = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? h + ':' + String(mm).padStart(2, '0') + ':' + ss : mm + ':' + ss;
};

/**
 * A duration in words: "25 giây", "4 phút 5 giây", "1 giờ 2 phút 9 giây", "1 ngày 3 giờ 55 phút".
 * From one day on the seconds are left out. Zero parts are left out ("2 giờ 5 giây").
 */
export const fmtDuration = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const parts = [[d, 'ngày'], [Math.floor((s % 86400) / 3600), 'giờ'], [Math.floor((s % 3600) / 60), 'phút']];
  if (!d) parts.push([s % 60, 'giây']);
  const out = parts.filter(([n]) => n > 0).map(([n, u]) => n + ' ' + u).join(' ');
  return out || '0 giây';
};

export const fmtDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ' '
    + d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
};

/** "vừa xong", "5 phút trước", "3 giờ trước", "2 ngày trước", then the date. */
export const fmtAgo = (iso) => {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const m = Math.floor((Date.now() - t) / 60000);
  if (m < 1) return 'vừa xong';
  if (m < 60) return m + ' phút trước';
  const h = Math.floor(m / 60);
  if (h < 24) return h + ' giờ trước';
  const d = Math.floor(h / 24);
  if (d < 30) return d + ' ngày trước';
  return new Date(iso).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
};

/* ---------------- question types ----------------
 * Each card: { key, id, type: 'FLASHCARD' | 'CHOICE', k, a, img, options, correct, multi, explain, theory, known, selected }
 *   img: picture shown with the question / Key side (images.js): '' none, https link or "img:<uuid>" uploaded.
 *   key: stable id in the browser (React key, study order); id: server id (new cards have a temporary id until saved).
 *   FLASHCARD: k = Key, a = answer. CHOICE: k = question, options [{id,text}], correct [id...], multi.
 *   known: currently right / learned; selected: the latest choice (CHOICE). */
export const isChoice = (c) => c.type === 'CHOICE';
export const isFlash = (c) => !isChoice(c);

/** Correct answer text to display (CHOICE: the correct options joined). */
export const answerText = (c) => (isChoice(c)
  ? c.options.filter((o) => c.correct.includes(o.id)).map((o) => o.text).join(' · ')
  : c.a);

/** Correct when every correct option is chosen and nothing extra (same as the server). */
export const gradeChoice = (c, selected) => {
  const s = new Set(selected || []);
  return s.size === c.correct.length && c.correct.every((id) => s.has(id));
};

export const nextOptionId = (c) => {
  const ids = new Set(c.options.map((o) => o.id));
  let n = 1;
  while (ids.has('o' + n)) n++;
  return 'o' + n;
};

export const newFlashcard = (k = '', a = '') => {
  const id = uid();
  return { key: id, id, type: 'FLASHCARD', k, a, img: '', known: false, selected: null };
};

export const newChoice = () => {
  const id = uid();
  return {
    key: id, id, type: 'CHOICE', k: '', a: '', img: '', options: [{ id: 'o1', text: '' }, { id: 'o2', text: '' }],
    correct: [], multi: false, explain: '', theory: '', known: false, selected: null,
  };
};

/** Input error of one question (same rules as the server), null if valid. i: position (0..). */
export function cardProblem(c, i) {
  const at = 'Câu ' + (i + 1) + ': ';
  // A picture can stand for the question text ("Đây là con gì?" + picture, or the picture alone)
  if (!String(c.k || '').trim() && !String(c.img || '').trim()) return at + (isChoice(c) ? 'chưa nhập câu hỏi.' : 'chưa nhập Key.');
  if (!isChoice(c)) return String(c.a || '').trim() ? null : at + 'chưa nhập đáp án.';
  if (c.options.length < 2) return at + 'cần ít nhất 2 đáp án.';
  if (c.options.some((o) => !String(o.text || '').trim())) return at + 'có đáp án đang để trống.';
  const texts = c.options.map((o) => norm(o.text));
  if (new Set(texts).size !== texts.length) return at + 'có 2 đáp án trùng nhau.';
  if (!c.correct.length) return at + 'chưa chọn đáp án đúng.';
  if (!c.multi && c.correct.length > 1) return at + 'có nhiều đáp án đúng thì cần bật "Cho chọn nhiều".';
  return null;
}

/** 1 correct answer + up to 3 taken from other cards (FLASHCARD cards only). field: 'a' (answer) or 'k' (key). */
export function buildOptions(card, field, pool) {
  const seen = new Set([norm(card[field])]);
  const pf = field === 'a' ? 'k' : 'a';
  const others = [];
  for (const c of shuffle(pool.filter(isFlash))) {
    if (c.key === card.key || norm(c[pf]) === norm(card[pf])) continue;
    const t = norm(c[field]);
    if (!t || seen.has(t)) continue;
    seen.add(t);
    others.push(c);
    if (others.length === 3) break;
  }
  return shuffle([card, ...others]).map((c) => ({ id: c.key, text: c[field] }));
}

/** Grades a written answer: accepts every spelling from cards with the same prompt, split on , ; / "hoặc" ("or"). */
export function gradeWritten(q, cards) {
  const u = norm(q.user || '');
  if (!u) return { ok: false };
  const pf = q.dir === 'k2a' ? 'k' : 'a';
  const af = q.dir === 'k2a' ? 'a' : 'k';
  const targets = cards.filter(isFlash).filter((c) => c.key === q.card.key || norm(c[pf]) === norm(q.prompt)).map((c) => c[af]);
  const alts = targets.flatMap((t) => [t, ...String(t).split(/[,;/]| hoặc /)]).map(norm).filter(Boolean);
  if (alts.includes(u)) return { ok: true };
  const um = noMarks(u);
  if (alts.some((a) => noMarks(a) === um)) return { ok: false, near: 'Gần đúng: sai hoặc thiếu dấu' };
  return { ok: false };
}

/** Ignore shortcuts while typing in an input. */
export const isTyping = (e) => !!e.target.closest?.('input,textarea,select,[contenteditable]');

/*
 * Shuffle preferences (this browser, per kind of set and per mode): q = question order, opts = order of a question's answers.
 * mode 'learn' ("Làm bài") and 'test' ("Kiểm tra") are kept apart: changing one never touches the other.
 * Default: Quiz in order (off), Flashcard shuffled (on).
 */
const SHUFFLE_KEY = 'study-quiz.shuffle.';
const shuffleKey = (kind, mode) => SHUFFLE_KEY + (mode === 'test' ? 'test.' : '') + (kind === 'QUIZ' ? 'QUIZ' : 'FLASHCARD');
export function readShuffle(kind, mode = 'learn') {
  const def = kind !== 'QUIZ';
  try {
    const v = JSON.parse(localStorage.getItem(shuffleKey(kind, mode)) || 'null');
    return { q: typeof v?.q === 'boolean' ? v.q : def, opts: typeof v?.opts === 'boolean' ? v.opts : def };
  } catch {
    return { q: def, opts: def };
  }
}
export function writeShuffle(kind, v, mode = 'learn') {
  try { localStorage.setItem(shuffleKey(kind, mode), JSON.stringify(v)); } catch { /* ignore */ }
}

/* After a right answer in "Làm bài": go to the next question by itself after this many ms (0 = off). */
const AUTONEXT_KEY = 'study-quiz.autonext';
export const AUTONEXT_CHOICES = [0, 500, 1000, 1500, 2000, 3000];
export function readAutoNext() {
  try {
    const v = Number(localStorage.getItem(AUTONEXT_KEY));
    return AUTONEXT_CHOICES.includes(v) ? v : 0;
  } catch {
    return 0;
  }
}
export function writeAutoNext(ms) {
  try { localStorage.setItem(AUTONEXT_KEY, String(ms)); } catch { /* ignore */ }
}

/* What a wrong answer does in "Làm bài": 'retry' = asked again later in the round, 'skip' = not asked again. */
const WRONG_KEY = 'study-quiz.wrong';
export function readWrongMode() {
  try { return localStorage.getItem(WRONG_KEY) === 'skip' ? 'skip' : 'retry'; } catch { return 'retry'; }
}
export function writeWrongMode(v) {
  try { localStorage.setItem(WRONG_KEY, v); } catch { /* ignore */ }
}

/** Name of a subset made from a result page ("Ôn câu sai bằng thẻ"...), e.g. "Câu sai · Kiểm tra 04/12 22:47". */
export function wrongSubsetName(label = 'Câu sai · Kiểm tra', d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${label} ${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
