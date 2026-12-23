"""Prepare the faithful vocabulary pages and reviewed pronunciation anchors.

Textbook images and transcriptions stay in ignored japanese/data/vocabulary/<id>/.
python -B -X utf8 tools/vocabulary/prepare.py 26-50 --pdf "C:/.../Ngữ pháp.pdf" --steps images,validate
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


def validate(lesson, folder, assets=False):
    assert lesson['schema'] == 1 and str(lesson['id']) in lesson_ids('26-50')
    assert len(lesson['pages']) == 2
    assert lesson['sections'] == [], 'Vocabulary never has grading or progress sections'
    expected = [2 + 6 * (int(lesson['id']) - 26), 3 + 6 * (int(lesson['id']) - 26)]
    assert [page['sourcePage'] for page in lesson['pages']] == expected, 'Wrong source book pages'
    for i, page in enumerate(lesson['pages'], 1):
        assert page['image'] == f'vocabulary-{i:02}.jpg'
        assert page['width'] > 0 and page['height'] > 0 and page['entries']
        previous = 0
        for entry in page['entries']:
            assert 0 < entry['y'] < 1 and entry['y'] > previous, 'Unsorted or duplicate speaker position'
            assert isinstance(entry['reading'], str) and entry['reading'].strip()
            assert not re.search(r'[{}\[\]ⅠⅡⅢ~～〜*※]', entry['reading']), 'Unreviewed OCR or grammar markers in pronunciation'
            previous = entry['y']
        if assets:
            from PIL import Image
            with Image.open(folder / page['image']) as image:
                assert image.size == (page['width'], page['height']), 'Image and speaker coordinate dimensions differ'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('lesson', nargs='?', default='26-50')
    parser.add_argument('--pdf', type=Path)
    parser.add_argument('--steps', default='validate')
    parser.add_argument('--force', action='store_true')
    args = parser.parse_args()
    try:
        ids = lesson_ids(args.lesson)
    except ValueError as error:
        parser.error(str(error))
    steps = set(args.steps.split(','))
    if steps - {'images', 'validate', 'upload'}:
        parser.error('Unknown step')
    if 'images' in steps and not args.pdf:
        parser.error('--pdf is required for images')
    doc = None
    if 'images' in steps:
        import pymupdf
        doc = pymupdf.open(args.pdf)
    try:
        for lid in ids:
            folder = DATA / lid
            lesson = json.loads((folder / 'lesson.json').read_text('utf-8'))
            validate(lesson, folder)
            if doc:
                for page in lesson['pages']:
                    path = folder / page['image']
                    if path.exists() and not args.force:
                        continue
                    pix = doc[page['sourcePage'] - 1].get_pixmap(dpi=190, annots=False)
                    assert (pix.width, pix.height) == (page['width'], page['height'])
                    pix.save(path, jpg_quality=92)
            validate(lesson, folder, assets=True)
            print(f"validated: {lid}, {sum(len(p['entries']) for p in lesson['pages'])} pronunciations")
    finally:
        if doc:
            doc.close()
    index = []
    for path in sorted(DATA.glob('*/lesson.json')):
        lesson = json.loads(path.read_text('utf-8'))
        index.append({'id': lesson['id'], 'title': lesson['title']})
    (DATA / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    if 'upload' in steps:
        # Reuse the established private-R2 uploader; empty sections mean no answer/timing projection.
        spec = importlib.util.spec_from_file_location('vocabulary_upload', HERE.parent / 'choukai' / 'prepare.py')
        shared = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(shared)
        shared.step_upload(args.force, DATA, 'library/japanese/vocabulary/')


if __name__ == '__main__':
    main()
