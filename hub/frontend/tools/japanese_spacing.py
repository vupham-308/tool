import re

RUBY = re.compile(r"\{([^|{}]+)\|([^{}]+)\}")
WORKBOOK_FIELDS = re.compile(r"(〔[^〕]+〕|（　）)")


def spaced_workbook_prompt(text, tagger):
    """Keep each fill-in marker and its choice labels byte-for-byte intact."""
    return ''.join(
        chunk if index % 2 else '\n'.join(
            spaced_prompt(line, tagger, break_after_no=False) for line in chunk.split('\n')
        )
        for index, chunk in enumerate(WORKBOOK_FIELDS.split(text))
    )


def spaced_prompt(prompt, tagger, *, break_after_no=True):
    """Add soft phrase breaks without altering the original prompt or splitting ruby markup."""
    boundaries = {}
    plain = []
    pos = 0
    for chunk in re.split(r'(\{[^|{}]+\|[^{}]+\})', prompt):
        ruby = RUBY.fullmatch(chunk)
        if ruby:
            plain.append(ruby[1])
            pos += len(ruby[1])
            boundaries[pos] = boundaries.get(pos - len(ruby[1]), 0) + len(chunk)
        else:
            start = boundaries.get(pos, 0)
            plain.append(chunk)
            for offset in range(1, len(chunk) + 1):
                boundaries[pos + offset] = start + offset
            pos += len(chunk)
    text = ''.join(plain)
    ends = []
    cursor = 0
    for word in tagger(text):
        start = text.index(word.surface, cursor)
        cursor = start + len(word.surface)
        ends.append((word, start, cursor))
    breaks = []
    for (word, _, end), (following, start, _) in zip(ends, ends[1:]):
        if end != start or end not in boundaries:
            continue
        if following.feature.pos1 in {'助詞', '助動詞', '接尾辞', '補助記号'} and following.surface not in '「『（':
            continue
        particle = word.feature.pos1 == '助詞' and (
            word.feature.pos2 in {'格助詞', '係助詞', '接続助詞', '副助詞'} or word.surface in {'は', 'も', 'の'})
        if word.surface == 'の' and not break_after_no:
            particle = False
        if particle or word.surface in '。、・→⇒／？！':
            breaks.append(boundaries[end])
    for index in reversed(breaks):
        prompt = prompt[:index] + ' ' + prompt[index:]
    return prompt
