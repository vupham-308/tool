export function vocabularyLesson(hash) {
  const value = /^#vocab-(\d+)$/.exec(hash)?.[1];
  return value && Number(value) >= 26 && Number(value) <= 50 ? value : '26';
}
