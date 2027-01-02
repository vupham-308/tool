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
    lesson['words'] = mark_words([line for line, _, _ in targets], lesson['id'], [], None, join_known_nouns=True)
    for line, owner, field in targets:
        if not line.get('w'):
            continue
        plain = FURI.sub(r'\1', line['t'])
        # JavaScript measures offsets in UTF-16, including when the text contains astral characters.
        offsets = [0]
        for char in plain:
            offsets.append(offsets[-1] + (2 if ord(char) > 0xffff else 1))
        owner[field] = [[offsets[start], offsets[end], *rest] for start, end, *rest in line['w']]
    return lesson


if __name__ == '__main__':
    for path in sorted(DATA.glob('*/lesson.json')):
        lesson = annotate(json.loads(path.read_text('utf-8')))
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), encoding='utf-8')
        print(f'{lesson["id"]}: {len(lesson["words"])}')
