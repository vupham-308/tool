"""Annotate the rendered workbook text with the reading exercises' shared dictionary."""
import json
from pathlib import Path
import re
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'choukai'))
from prepare import FURI, mark_words

DATA = HERE.parents[1] / 'japanese' / 'data' / 'bunkei'
FIELDS = re.compile(r'(〔[^〕]+〕|（　）)')
# Keep longer grammatical expressions first. The same kana can also be a literal verb.
PHRASES = [
    (r'について(?!い(?:る|た|て|ない|なかった|ます|ました|く|った|って|け)|おり|くる|きた|きて|来|行)',
     'について', 'về, liên quan đến'),
    (r'によると|によれば', 'によると', 'theo, theo thông tin từ'),
    (r'とおりに', 'とおりに', 'đúng theo, đúng như'),
    (r'ように(?:する|し(?:て|た|ます|ました|ない))', 'ようにする', 'cố gắng hoặc chủ động làm để thành thói quen'),
    (r'ように(?:なる|な(?:った|って|り(?:ます|ました)|らない))', 'ようになる', 'trở nên, bắt đầu làm được hoặc có thói quen'),
]
PHRASE_PATTERN = re.compile('|'.join(f'(?P<p{i}>{pattern})' for i,(pattern,_,_) in enumerate(PHRASES)))


def phrase_marks(text, words):
    marks = []
    # Display spacing may separate a particle from its phrase. Keep original offsets for ruby and the UI.
    for line in re.finditer(r'[^\r\n]+', text):
        offsets = [line.start()+i for i,c in enumerate(line.group()) if not c.isspace()]
        compact = ''.join(text[i] for i in offsets)
        for match in PHRASE_PATTERN.finditer(compact):
            _, lemma, meaning = PHRASES[int(match.lastgroup[1:])]
            start, end = offsets[match.start()], offsets[match.end()-1]+1
            words[lemma] = {'r': lemma, 'pos': 'mẫu ngữ pháp', 'vi': meaning}
            marks.append([start, end, lemma, match.group()])
    return marks


def annotate(lesson):
    targets = []

    def collect(text, owner, field):
        if text:
            targets.append(({'t': text}, owner, field))

    for section in lesson['sections']:
        for block in section['blocks']:
            for field in ('passage', 'example', 'bank'):
                block.pop(field + 'Words', None)
                collect(block.get(field), block, field + 'Words')
            for item in block['items']:
                item.pop('promptWords', None)
                parts = FIELDS.split(item.get('textDisplay', item.get('text', '')))
                marks = {}
                for index in range(0, len(parts), 2):
                    collect(parts[index], marks, str(index))
                if parts[0] or len(parts) > 1:
                    item['promptWords'] = marks
    words = mark_words([line for line, _, _ in targets], lesson['id'], [], None, join_known_nouns=True)
    used = set()
    for line, owner, field in targets:
        plain = FURI.sub(r'\1', line['t'])
        phrases = phrase_marks(plain, words)
        marks = sorted(phrases + [m for m in line.get('w', [])
                       if not any(m[0] < p[1] and p[0] < m[1] for p in phrases)])
        if not marks:
            continue
        # JavaScript measures offsets in UTF-16, including when the text contains astral characters.
        offsets = [0]
        for char in plain:
            offsets.append(offsets[-1] + (2 if ord(char) > 0xffff else 1))
        owner[field] = [[offsets[start], offsets[end], *rest] for start, end, *rest in marks]
        used.update(mark[2] for mark in marks)
    lesson['words'] = {lemma: definition for lemma, definition in words.items() if lemma in used}
    return lesson


if __name__ == '__main__':
    for path in sorted(DATA.glob('*/lesson.json')):
        lesson = annotate(json.loads(path.read_text('utf-8')))
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), encoding='utf-8')
        print(f'{lesson["id"]}: {len(lesson["words"])}')
