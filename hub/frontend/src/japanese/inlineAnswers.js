/** Only complete text blanks become embedded fields; option and free-writing tasks keep their UI. */
export function inlineParts(prompt, fields) {
  if (!prompt || !fields.length || fields.some((f) => f.type !== 'text' || f.multiline)) return null;
  const parts = prompt.split(/（[\s　]*）|\([\s　]*\)/u);
  return parts.length === fields.length + 1 ? parts : null;
}

/** Approximate Japanese em width of the book's canonical answer, without exposing the answer itself. */
export function answerEm(answer) {
  const text = typeof answer === 'object' ? answer?.show : answer;
  if (!text) return 6;
  const plain = text.split('／')[0].replace(/\{([^|{}]+)\|([^{}]+)\}/g, '$1');
  const cells = [...plain].reduce(
    (sum, c) => sum + (c.codePointAt(0) > 255 ? 1 : /\s/u.test(c) ? 0.3 : 0.55),
    0,
  );
  return Math.max(2, Math.ceil(cells * 4) / 4 + 0.5);
}
