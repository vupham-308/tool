"""Validate and upload the transcribed textbook vocabulary.

Transcriptions stay in ignored japanese/data/vocabulary/<id>/lesson.json.
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps validate
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --steps upload

Upload is explicit; it does not write answer keys, progress, or SQL.
"""
import argparse
import importlib.util
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / 'japanese' / 'data' / 'vocabulary'


def lesson_ids(value):
    match = re.fullmatch(r'(\d+)(?:-(\d+))?', value)
    if not match:
        raise ValueError('Use a lesson number or range, such as 26-50')
    first, last = int(match[1]), int(match[2] or match[1])
    if not 26 <= first <= last <= 50:
        raise ValueError('Lesson range must stay within 26-50')
    return [str(n) for n in range(first, last + 1)]


def validate(lesson, lid):
    assert lesson['schema'] == 2 and lesson['id'] == lid
    assert len(lesson['pages']) == 2
    assert lesson['sections'] == [], 'Vocabulary never has grading or progress sections'
    expected = [2 + 6 * (int(lesson['id']) - 26), 3 + 6 * (int(lesson['id']) - 26)]
    assert [page['sourcePage'] for page in lesson['pages']] == expected, 'Wrong source book pages'
    for page in lesson['pages']:
        assert set(page) == {'sourcePage', 'entries'} and page['entries']
        for entry in page['entries']:
            assert entry['section'] in ('Từ vựng chính', 'Hội thoại', 'Đọc thêm')
            for field in ('reading', 'kana', 'meaning'):
                assert isinstance(entry[field], str) and entry[field].strip(), (lid, page['sourcePage'], field, entry)
            assert isinstance(entry['kanji'], str)
            assert not re.search(r'[{}\[\]ⅠⅡⅢ~～〜*※]', entry['reading']), 'Unreviewed OCR or grammar markers in pronunciation'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lesson', nargs='?', default='26-50')
    parser.add_argument('--steps', default='validate')
    parser.add_argument('--force', action='store_true')
    args = parser.parse_args()
    try:
        ids = lesson_ids(args.lesson)
    except ValueError as error:
        parser.error(str(error))
    steps = set(args.steps.split(','))
    if steps - {'validate', 'upload'}:
        parser.error('Unknown step')
    index = []
    for lid in lesson_ids('26-50'):
        path = DATA / lid / 'lesson.json'
        if lid not in ids and not path.exists():
            continue
        lesson = json.loads(path.read_text('utf-8'))
        if lid in ids or 'upload' in steps:
            validate(lesson, lid)
            print(f"validated: {lid}, {sum(len(p['entries']) for p in lesson['pages'])} vocabulary entries")
        if lesson['schema'] != 2:
            continue
        index.append({'id': lesson['id'], 'title': lesson['title']})
    (DATA / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    if 'upload' in steps:
        # Reuse the established private-R2 uploader; empty sections mean no answer/timing projection.
        spec = importlib.util.spec_from_file_location('vocabulary_upload', HERE.parent / 'choukai' / 'prepare.py')
        shared = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(shared)
        files = {'index.json', *(f"{item['id']}/lesson.json" for item in index)}
        shared.step_upload(args.force, DATA, 'library/japanese/vocabulary/', include=files.__contains__)


if __name__ == '__main__':
    main()
