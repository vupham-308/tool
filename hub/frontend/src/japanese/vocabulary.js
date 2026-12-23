export function vocabularyLesson(hash) {
  const value = /^#vocab-(\d+)$/.exec(hash)?.[1];
  return value && Number(value) >= 26 && Number(value) <= 50 ? value : '26';
}

export function vocabularyTarget(hash) {
  const value = /^#(?:hon-|mon-|doc-)?(\d+)(?:-|$)/.exec(hash)?.[1];
  return `#vocab-${value && Number(value) >= 26 && Number(value) <= 50 ? value : '26'}`;
}
