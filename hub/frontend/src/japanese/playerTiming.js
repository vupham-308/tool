export const lineTimed = (line) =>
  Number.isFinite(line.start) && Number.isFinite(line.end) && line.start >= 0 && line.end > line.start;

export function lineTime(seconds) {
  if (!Number.isFinite(seconds)) return '—';
  const ticks = Math.max(0, Math.round(seconds * 100));
  return `${Math.floor(ticks / 6000)}:${String(Math.floor((ticks % 6000) / 100)).padStart(2, '0')}.${String(ticks % 100).padStart(2, '0')}`;
}

/** Published recording times work without a DB import; valid admin edits take precedence. */
export function withLineTiming(script, fixes) {
  return script.map((line, i) => {
    const pair = fixes?.[i];
    const patched = pair && { ...line, start: pair[0], end: pair[1] };
    return patched && lineTimed(patched) ? patched : line;
  });
}
