// The last place the learner was on /japanese/: which part (Giáo trình, Nghe hiểu, Đọc hiểu, Nghe giáo trình) and, for each
// part, the lesson + section hash. Opening the page without a hash goes back there; switching part tabs returns to
// where that part was left.
const KEY = 'jp-spot';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

/** Remember `hash` (e.g. "#mon-33-2") as the current place in `part`. */
export function saveSpot(part, hash) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), part, [part]: hash })); } catch { /* ignore */ }
}

/** The hash last saved for `part`, or for the last used part when `part` is left out. */
export function spotOf(part) {
  const s = read();
  return s[part || s.part] || '';
}
