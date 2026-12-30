// Opening /japanese/ without a hash goes back to the last saved lesson and section.
const KEY = 'jp-spot';

const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };

/** Old textbook listening bookmarks now open the corresponding Honsatsu exercise. */
export function studyHash(hash) {
  const legacy = /^#mon(?:-(\d+)(?:-(\d+))?)?$/.exec(hash);
  return legacy ? `#hon-${legacy[1] || '26'}-m${legacy[2] === '2' ? '2' : '1'}` : hash;
}

function lessonNumber(hash) {
  return /^#(?:(?:hon|work|vocab|doc)-)?(2[6-9]|[34][0-9]|50)(?:-|$)/.exec(studyHash(hash))?.[1];
}

export function tabTarget(part, currentHash, savedHash, lastLesson) {
  const lesson = lessonNumber(currentHash) || lastLesson;
  if (!lesson || lessonNumber(savedHash) === lesson) return savedHash;
  switch (part) {
    case 'honsatsu': return `#hon-${lesson}-models`;
    case 'bunkei': return `#work-${lesson}-1`;
    case 'vocabulary': return `#vocab-${lesson}`;
    case 'choukai': return `#${lesson}-1`;
    case 'dokkai': return `#doc-${lesson}-1`;
    default: return savedHash;
  }
}

export function tabSpot(part, currentHash) {
  const saved = read();
  return tabTarget(part, currentHash, saved[part] || '', saved.lesson);
}

/** Remember `hash` (e.g. "#hon-33-m2") as the current place in `part`. */
export function saveSpot(part, hash) {
  try {
    const saved = read();
    const lesson = lessonNumber(hash) || saved.lesson;
    localStorage.setItem(KEY, JSON.stringify({ ...saved, lesson, part, [part]: hash }));
  } catch { /* ignore */ }
}

/** The hash last saved for `part`, or for the last used part when `part` is left out. */
export function spotOf(part) {
  const s = read();
  return studyHash(s[part || s.part] || '');
}
