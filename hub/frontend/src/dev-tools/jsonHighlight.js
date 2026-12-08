// Colours for JSON shown in "Kết quả" of the JSON tool: keys, strings, numbers, true / false / null, and brackets
// coloured by nesting depth (easier to see where an object ends). Returns HTML (text escaped).

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const span = (c, s) => `<span class="j-${c}">${esc(s)}</span>`;
const TOKEN = /("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false)\b|\b(null)\b|([[{])|([\]}])|([,:])/g;

/** Above this size the text is shown without colours (thousands of spans would slow the page down). */
export const HIGHLIGHT_MAX = 400_000;

export function highlightJson(text) {
  if (text.length > HIGHLIGHT_MAX) return esc(text);
  let out = '';
  let last = 0;
  let depth = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += esc(text.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[1] !== undefined) out += m[2] !== undefined ? span('key', m[1]) + span('p', m[2]) : span('str', m[1]);
    else if (m[3] !== undefined) out += span('num', m[3]);
    else if (m[4] !== undefined) out += span('bool', m[4]);
    else if (m[5] !== undefined) out += span('null', m[5]);
    else if (m[6] !== undefined) out += span('b' + (depth++ % 3), m[6]);
    else if (m[7] !== undefined) out += span('b' + (Math.max(0, --depth) % 3), m[7]);
    else out += span('p', m[8]);
  }
  return out + esc(text.slice(last));
}
