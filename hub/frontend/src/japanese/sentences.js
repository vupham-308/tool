// Offsets remain UTF-16 offsets into the original plain text, just like word marks.
export function sentenceEnds(text) {
  const closers = { '「': '」', '『': '』', '（': '）', '(': ')', '“': '”' };
  const stack = [], ends = [];
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (closers[c]) stack.push(closers[c]);
    else if (c === stack.at(-1)) stack.pop();
    if (c === '\n') stack.length = 0;
    if (stack.length) continue;
    const next = text[i + 1] || '';
    if (c === '\n' || (/[。！？!?]/u.test(c) && !/[。！？!?]/u.test(next)) ||
        (/[」』”]/u.test(c) && /[。！？!?]/u.test(text[i - 1]) && !/^(と|って|など|、|。|に|を|が|で|の|は)/u.test(text.slice(i+1)))) {
      ends.push(i + 1);
    }
  }
  if (ends.at(-1) !== text.length) ends.push(text.length);
  return ends;
}
