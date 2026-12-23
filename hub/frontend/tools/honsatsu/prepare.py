"""Prepare an authored Honsatsu lesson without putting book content in the application bundle.

python -X utf8 tools/honsatsu/prepare.py 34 --book "C:/.../N4" --steps audio,images,align,words,validate,db
python -X utf8 tools/honsatsu/prepare.py 34 --steps validate,db
python -X utf8 tools/honsatsu/prepare.py 34 --steps upload

Author japanese/data/honsatsu/<id>/lesson.json first (see .claude/skills/honsatsu-lesson/SKILL.md).
The default only validates and builds the index; upload is an explicit step. All page numbers in crops.json are
one-based PDF pages; rectangles are fractions of page width/height. Existing admin timings are kept by default.
"""
import argparse
import math
import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / 'japanese' / 'data' / 'honsatsu'
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('choukai_prepare', HERE.parent / 'choukai' / 'prepare.py')
ck = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ck)


def inline_widths(lesson):
    """Publish only field widths for in-sentence blanks; the answer keys remain private."""
    changed = False
    for section in lesson['sections']:
        for item in section['items']:
            fields = item.get('fields') or section['fields']
            blanks = re.findall(r'（[\s　]*）|\([\s　]*\)', item.get('prompt', ''))
            if not fields or len(blanks) != len(fields) or any(f.get('type') != 'text' or f.get('multiline') for f in fields):
                continue
            widths = []
            for answer in item['answer']:
                text = answer.get('show', '') if isinstance(answer, dict) else answer or ''
                if not text:
                    widths.append(6)
                    continue
                plain = ck.FURI.sub(r'\1', text.split('／')[0])
                cells = sum(1 if ord(c) > 255 else .3 if c.isspace() else .55 for c in plain)
                widths.append(max(2, math.ceil(cells * 4) / 4 + .5))
            if item.get('answerWidths') != widths:
                item['answerWidths'] = widths
                changed = True
    return changed


def validate(lesson, out, assets=False):
    sections = lesson['sections']
    assert sections and lesson['schema'] == 1
    assert len({s['no'] for s in sections}) == len(sections), 'Duplicate section number'
    assert len({s['slug'] for s in sections}) == len(sections), 'Duplicate section slug'
    for s in sections:
        assert 1 <= s['no'] <= 99
        assert re.fullmatch(r'[a-z0-9]+', s['slug'])
        assert s['tab'] in {'models', 'dialogue', 'practice', 'exercises'}
        if s.get('course'):
            assert s['course'] == 'mondai' and s['no'] in (1, 2)
            continue
        if s['kind'] == 'task':
            assert s['items'] and s['fields']
            for it in s['items']:
                fields = it.get('fields') or s['fields']
                assert len(it['answer']) == len(fields), s['slug']
                if s.get('open'):
                    assert all(a is None for a in it['answer']), s['slug']
                else:
                    assert all(a is not None for a in it['answer']), s['slug']
                for a, f in zip(it['answer'], fields):
                    if a is not None and f.get('options'):
                        assert a in f['options'], (s['slug'], a)
        if s['kind'] == 'builder':
            assert s['builders'], s['slug']
            for builder in s['builders']:
                assert builder['choices'] and len(builder['choices']) == len(builder['sentences']), s['slug']
        if s['kind'] == 'roleplay':
            assert s['variants'], s['slug']
            for variant in s['variants']:
                assert variant['turns'] and all(line['sp'] in ('A', 'B') and line['t'] for line in variant['turns']), s['slug']
        images = [s.get('image'), s.get('exampleImage'), *[it.get('image') for it in s['items']]]
        for filename in [*images, f"{s['track']}.mp3" if s.get('track') else None]:
            if assets and filename:
                assert (out / filename).is_file(), f'Missing asset: {filename}'
        for line in s.get('script', []):
            if 'start' in line:
                assert 0 <= line['start'] < line['end'], (s['slug'], line)
        if s.get('publishTiming'):
            assert s['kind'] == 'dialogue' and s['script'], s['slug']
            assert all(isinstance(line.get('start'), (int, float)) and isinstance(line.get('end'), (int, float))
                       for line in s['script']), f"Missing published times: {s['slug']}"
    print(f"validated: {lesson['id']}, {len(sections)} units")


def textbook_pdf(book):
    return next(p for p in book.glob('*.pdf') if 'Honsatsu' in p.name)


def align_response_starts(section, words):
    """Include a short spoken reply when Whisper transcribed it differently (ええ / はい).

    Use the recognizer's actual word boundaries, never a duration inferred from text length.
    Keep the adjoining line ends consistent with the corrected starts.
    """
    replies = {'ええ', 'はい', 'え', 'えっ', 'うん'}
    for i, line in enumerate(section['script']):
        text = ck.FURI.sub(r'\1', line['t'])
        if i == 0 or not re.match(r'^(ええ|はい|えっ)[。！？]', text):
            continue
        previous = section['script'][i - 1]
        candidates = [w for w in words if re.sub(r'[\s。、？！?!]', '', w[0]) in replies
                      and max(previous['start'] + .1, line['start'] - 2) <= w[1] <= line['start'] + .2]
        if candidates:
            start = round(max(0, candidates[-1][1] - .15), 2)
            if previous['start'] < start < line['end']:
                line['start'] = start
                previous['end'] = start


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('lesson')
    p.add_argument('--book', type=Path)
    p.add_argument('--steps', default='validate')
    p.add_argument('--model', default='small')
    p.add_argument('--force', action='store_true')
    args = p.parse_args()
    if not re.fullmatch(r'\d+', args.lesson):
        p.error('lesson must be numeric')
    steps = args.steps.split(',')
    if set(steps) - {'audio', 'images', 'align', 'words', 'validate', 'db', 'upload'}:
        p.error('unknown step')
    if {'audio', 'images'} & set(steps) and not args.book:
        p.error('audio/images require --book')
    out = DATA / args.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    if inline_widths(lesson):
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    validate(lesson, out)
    # Only local media sections belong here. 問題 1/2 keep their existing mondai media and progress.
    local_sections = [s for s in lesson['sections'] if not s.get('course')]
    audio_sections = [s for s in local_sections if s.get('track')]
    if 'audio' in steps:
        for s in audio_sections:
            dst = out / f"{s['track']}.mp3"
            if dst.exists() and not args.force:
                continue
            track = int(s['track'].removeprefix('CD'))
            src = args.book / 'Nghe Honsatsu' / f'minna_shokyu_2_{track:03}.mp3'
            subprocess.run([ck.ffmpeg(), '-y', '-loglevel', 'error', '-i', str(src), '-ac', '1', '-b:a', '96k', str(dst)], check=True)
            print('audio', dst.name)
    if 'images' in steps:
        import pymupdf
        crops = json.loads((HERE / 'crops.json').read_text('utf-8')).get(args.lesson, {})
        with pymupdf.open(textbook_pdf(args.book)) as doc:
            for filename, crop in crops.items():
                dst = out / filename
                if dst.exists() and not args.force:
                    continue
                page = doc[crop['page'] - 1]
                x0, y0, x1, y1 = crop['rect']
                clip = pymupdf.Rect(x0 * page.rect.width, y0 * page.rect.height, x1 * page.rect.width, y1 * page.rect.height)
                page.get_pixmap(dpi=crop.get('dpi', 180), clip=clip).save(dst, jpg_quality=88)
                print('image', filename)
    if 'align' in steps:
        ck.ARGS = args
        ck.step_align({**lesson, 'sections': audio_sections}, out, args.force)
        for section in audio_sections:
            words_path = out / f"{section['track']}.words.json"
            if words_path.exists():
                align_response_starts(section, json.loads(words_path.read_text('utf-8')))
    if 'words' in steps:
        lines = [line for sec in audio_sections for line in sec['script']]
        lesson['words'] = ck.mark_words(lines, lesson['id'], [f"hon{lesson['id']}:", f"{lesson['id']}:"], HERE / 'vocab-todo.json')
    if {'words', 'align'} & set(steps):
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    if 'validate' in steps:
        validate(lesson, out, assets=True)
        # Reuse the published Mondai data; fail clearly if the two listening exercises are absent locally.
        for s in lesson['sections']:
            if s.get('course'):
                source = json.loads((DATA.parent / 'mondai' / lesson['id'] / 'lesson.json').read_text('utf-8'))
                assert any(sec['no'] == s['no'] for sec in source['sections']), s['slug']
    index = []
    for f in sorted(DATA.glob('*/lesson.json')):
        data = json.loads(f.read_text('utf-8'))
        index.append({ 'id': data['id'], 'title': data['title'], 'sections': len(data['sections']) })
    (DATA / 'index.json').write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    if 'db' in steps or 'upload' in steps:
        # DB helpers need only task answer keys and genuine recorded dialogue timings.
        # Reading/building/roleplay completion is saved as ungraded progress.
        original_rows = ck.db_rows
        def local_rows(data):
            return original_rows({**data, 'sections': [s for s in data['sections']
                if not s.get('course') and (s['kind'] == 'task' or s.get('track'))]})
        ck.db_rows = local_rows
        ck.step_db(args.force and 'db' in steps, DATA, 'honsatsu')
    if 'upload' in steps:
        ck.step_upload(args.force, DATA, 'library/japanese/honsatsu/')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
