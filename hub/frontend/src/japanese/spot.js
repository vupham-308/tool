// Opening /japanese/ without a hash goes back to the last saved lesson and section.
const KEY = 'jp-spot';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

/** Old textbook listening bookmarks now open the corresponding Honsatsu exercise. */
export function studyHash(hash) {
  const legacy = /^#mon(?:-(\d+)(?:-(\d+))?)?$/.exec(hash);
  return legacy ? `#hon-${legacy[1] || '26'}-m${legacy[2] === '2' ? '2' : '1'}` : hash;
}

/** Remember `hash` (e.g. "#hon-33-m2") as the current place in `part`. */
export function saveSpot(part, hash) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...read(), part, [part]: hash })); } catch { /* ignore */ }
}

/** The hash last saved for `part`, or for the last used part when `part` is left out. */
export function spotOf(part) {
  const s = read();
  return studyHash(s[part || s.part] || '');
}
