// Saving words to the user's flashcard sets in Study quiz (study-quiz/backend, /study-quiz/api/sets, same sign-in).
// The user picks any FLASHCARD set they can edit, or creates one; the last pick is remembered in localStorage.
import { authFetch } from '../shared/auth.js';

const API = '/study-quiz/api/sets';
const LAST = 'jp-flashcard-set';
export const SUGGESTED = 'Tiếng Nhật – Từ của tôi';

async function call(method, path, body) {
  let resp;
  try {
    resp = await authFetch(API + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw Object.assign(new Error('Không kết nối được máy chủ.'), { status: 0 });
  }
  let data = null;
  try { data = await resp.json(); } catch { /* empty */ }
  if (!resp.ok) throw Object.assign(new Error(data?.message || `Máy chủ báo lỗi (${resp.status}).`), { status: resp.status });
  return data;
}

export const lastSet = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
const remember = (id) => { try { localStorage.setItem(LAST, id); } catch { /* ignore */ } };

/** Flashcard sets the user can add to (own + shared with "Được sửa"), most recently changed first. */
export async function editableSets() {
  const all = await call('GET', '');
  return all.filter((s) => s.kind === 'FLASHCARD' && s.role !== 'VIEWER')
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}

/** The card for a word: front = word (reading), back = meaning, explanation = the sentence it came from. */
export function cardOf(word, sentence, where) {
  const front = word.r && word.r !== word.lemma ? `${word.lemma}（${word.r}）` : word.lemma;
  return {
    type: 'FLASHCARD',
    prompt: front,
    answer: word.vi,
    explain: [sentence, where].filter(Boolean).join('\n'),
  };
}

/** Creates a set with these cards. Returns { id, name }. */
export async function addToNewSet(name, cards) {
  const set = await call('POST', '', { name: name.trim(), kind: 'flashcard', questions: cards });
  remember(set.id);
  return { id: set.id, name: set.name };
}

/** Adds the cards at the end of a set, skipping words it already has. Returns { added, name }. */
export async function addToSet(id, cards, retry = true) {
  const set = await call('GET', `/${id}`);
  remember(id);
  const have = new Set(set.questions.map((q) => q.prompt?.trim()));
  const todo = cards.filter((c) => !have.has(c.prompt) && have.add(c.prompt));
  if (!todo.length) return { added: 0, name: set.name };
  try {
    await call('PATCH', `/${id}`, {
      version: set.version,
      changed: todo.map((question, k) => ({ ref: 'jp-word-' + k, position: set.questions.length + k, question })),
    });
  } catch (e) {
    // Someone saved the set meanwhile: read it again and retry once
    if (e.status === 409 && retry) return addToSet(id, cards, false);
    throw e;
  }
  return { added: todo.length, name: set.name };
}
