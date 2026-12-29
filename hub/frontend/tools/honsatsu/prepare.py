"""Prepare an authored Honsatsu lesson without putting book content in the application bundle.

python -X utf8 tools/honsatsu/prepare.py 34 --book "C:/.../N4" --steps audio,images,align,words,validate,db
python -X utf8 tools/honsatsu/prepare.py 34 --steps validate,db
python -X utf8 tools/honsatsu/prepare.py 34 --steps upload
python -X utf8 tools/honsatsu/prepare.py 26-33 --steps validate,db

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


def mark_lesson_words(lesson):
    """Tokenize audio scripts and reading passages with the same vocabulary pipeline."""
    lines = [line for section in lesson['sections'] for line in section.get('script', [])]
    passages = [(section, {'t': section['passage']}) for section in lesson['sections'] if section.get('passage')]
    lines.extend(line for _, line in passages)
    lesson['words'] = ck.mark_words(lines, lesson['id'], [f"hon{lesson['id']}:", f"{lesson['id']}:"], HERE / 'vocab-todo.json')
    for section, line in passages:
        section['passageWords'] = line.get('w', [])


def spaced_prompt(prompt, tagger):
    """Add soft phrase breaks without altering the original prompt or splitting ruby markup."""
    boundaries = {}
    plain = []
    pos = 0
    for chunk in re.split(r'(\{[^|{}]+\|[^{}]+\})', prompt):
        ruby = ck.FURI.fullmatch(chunk)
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
        if particle or word.surface in '。、・→⇒／？！':
            breaks.append(boundaries[end])
    for index in reversed(breaks):
        prompt = prompt[:index] + ' ' + prompt[index:]
    return prompt


def space_task_prompts(lesson):
    from fugashi import Tagger
    tagger = Tagger()
    changed = False
    for section in lesson['sections']:
        for item in section['items']:
            prompt = item.get('prompt')
            if not prompt:
                continue
            spaced = spaced_prompt(prompt, tagger)
            if spaced != item.get('promptDisplay', prompt):
                item['promptDisplay'] = spaced
                changed = True
    return changed


def workbook_layout(lesson):
    path = HERE / 'workbook.json'
    layouts = json.loads(path.read_text('utf-8')) if path.exists() else {}
    layout = layouts.get(lesson['id'])
    if layout is not None and lesson.get('workbook') != layout:
        lesson['workbook'] = layout
        return True
    return False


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
        images = [s.get('image'), s.get('exampleImage'), *s.get('images', []), *s.get('sourceImages', []),
                  *(variant.get('image') for variant in s.get('variants', [])),
                  *(it.get(key) for it in s['items'] for key in ('image', 'promptImage'))]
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
    workbook_pages = lesson.get('workbook', {}).get('pages', [])
    covered = set()
    sources = {}
    if workbook_pages:
        for unit in sections:
            if unit['tab'] not in {'practice', 'exercises'} or unit['kind'] == 'roleplay':
                continue
            store = unit.get('course', 'honsatsu')
            if store == 'mondai':
                source = json.loads((DATA.parent / 'mondai' / lesson['id'] / 'lesson.json').read_text('utf-8'))
                sources[(store, unit['no'])] = next(s for s in source['sections'] if s['no'] == unit['no'])
            else:
                sources[(store, unit['no'])] = unit
    for page in workbook_pages:
        assert page['tab'] in {'practice', 'exercises'}
        if assets:
            assert (out / page['image']).is_file(), f"Missing book page: {page['image']}"
        for slot in page['slots']:
            assert 0 <= slot['y'] <= 1 and 0 <= slot['x'] < 1 and 0 < slot['width'] <= 1 - slot['x'] + .001
            target = next(s for s in sections if s['no'] == slot['section'] and s.get('course', 'honsatsu') == slot.get('course', 'honsatsu'))
            assert target['tab'] == page['tab'], 'Workbook page in wrong scope'
            store = slot.get('course', 'honsatsu')
            source = sources[(store, slot['section'])]
            assert 0 <= slot['item'] < len(source['items'])
            item = source['items'][slot['item']]
            fields = item.get('fields') or source['fields']
            if 'choiceAreas' in slot:
                field = fields[slot.get('field', 0)]
                assert 'field' in slot or len(fields) == 1, 'Choice position needs one answer field'
                labels = slot.get('choiceLabels', field.get('options', []))
                assert labels and len(slot['choiceAreas']) == len(labels), 'Missing workbook option position'
                for x, y, width, height in slot['choiceAreas']:
                    assert 0 <= x < x + width <= 1 and 0 <= y < y + height <= 1, 'Invalid workbook option position'
            for f in [slot['field']] if 'field' in slot else range(len(fields)):
                assert 0 <= f < len(fields), 'Unknown workbook answer field'
                key = (store, slot['section'], slot['item'], f)
                assert key not in covered, f'Duplicate workbook answer: {key}'
                covered.add(key)
    if workbook_pages:
        expected = {(store, no, i, f) for (store, no), source in sources.items()
                    for i, item in enumerate(source['items']) if not item.get('example')
                    for f in range(len(item.get('fields') or source['fields']))}
        assert covered == expected, f'Workbook answer coverage mismatch: missing={expected - covered}, extra={covered - expected}'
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


def lesson_ids(value):
    """Accept a single numeric lesson or an inclusive range, without expanding arbitrary input."""
    if re.fullmatch(r'\d+', value):
        return [str(int(value))]
    match = re.fullmatch(r'(\d+)-(\d+)', value)
    if not match:
        raise ValueError('lesson must be numeric or an inclusive range such as 26-33')
    first, last = map(int, match.groups())
    if not 26 <= first <= last <= 50:
        raise ValueError('lesson ranges must stay within 26-50 and run in ascending order')
    return [str(n) for n in range(first, last + 1)]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('lesson')
    p.add_argument('--book', type=Path)
    p.add_argument('--steps', default='validate')
    p.add_argument('--model', default='small')
    p.add_argument('--force', action='store_true')
    args = p.parse_args()
    try:
        lessons = lesson_ids(args.lesson)
    except ValueError as error:
        p.error(str(error))
    steps = args.steps.split(',')
    if set(steps) - {'audio', 'images', 'align', 'words', 'spacing', 'validate', 'db', 'upload'}:
        p.error('unknown step')
    if {'audio', 'images'} & set(steps) and not args.book:
        p.error('audio/images require --book')
    if len(lessons) > 1:
        # Prepare every requested lesson first; aggregate SQL and tree upload run only once, after all succeed.
        local_steps = [step for step in steps if step not in {'db', 'upload'}] or ['validate']
        for lid in lessons:
            command = [sys.executable, '-B', '-X', 'utf8', str(Path(__file__).resolve()), lid,
                       '--steps', ','.join(local_steps), '--model', args.model]
            if args.book:
                command.extend(['--book', str(args.book)])
            if args.force:
                command.append('--force')
            subprocess.run(command, check=True)
        steps = [step for step in steps if step in {'db', 'upload'}]
        if not steps:
            return
    args.lesson = lessons[-1]
    out = DATA / args.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    changed = inline_widths(lesson)
    changed = workbook_layout(lesson) or changed
    if 'spacing' in steps:
        changed = space_task_prompts(lesson) or changed
    if changed:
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
                # Exclude PDF annotations: handwritten answers/circles must not leak into exercise pictures.
                page.get_pixmap(dpi=crop.get('dpi', 180), clip=clip, annots=False).save(dst, jpg_quality=88)
                print('image', filename)
    if 'align' in steps:
        ck.ARGS = args
        ck.step_align({**lesson, 'sections': audio_sections}, out, args.force)
        for section in audio_sections:
            words_path = out / f"{section['track']}.words.json"
            if words_path.exists():
                align_response_starts(section, json.loads(words_path.read_text('utf-8')))
    if 'words' in steps:
        mark_lesson_words(lesson)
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
