"""Repair numbered audio boundaries from existing local recordings and Whisper caches."""
import argparse
import json
from collections import Counter
from pathlib import Path

from prepare import DATA, numbered_boundaries, speech_spans, star_boundaries


def timing_statement(course, lesson, section, i, old_end, old_start, cut):
    """Change only the two endpoints. Leave a conflicting admin edit alone."""
    previous, current = f"'{{{i - 1},1}}'", f"'{{{i},0}}'"
    return f"""UPDATE jp_timing
SET lines = jsonb_set(jsonb_set(lines::jsonb, {previous}, '{cut}'::jsonb), {current}, '{cut}'::jsonb)::text,
    updated_at = now()
WHERE course = '{course}' AND lesson = '{lesson}' AND section = {section}
  AND (lines::jsonb #>> '{{{i - 1},0}}')::numeric < {cut}
  AND (lines::jsonb #>> '{{{i},1}}')::numeric > {cut}
  AND ((lines::jsonb #>> {previous})::numeric <> {cut} OR (lines::jsonb #>> {current})::numeric <> {cut})
  AND (updated_by = '00000000-0000-0000-0000-000000000000'
       OR ((lines::jsonb #>> {previous})::numeric IN ({old_end}, {cut})
           AND (lines::jsonb #>> {current})::numeric IN ({old_start}, {cut})));
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--apply', action='store_true', help='Update local lesson files and write timing-only SQL')
    parser.add_argument('--star-cues', action='store_true', help='Repair the cue tones before Mondai ★ statements')
    args = parser.parse_args()
    stats = Counter()
    statements = []
    changes = []
    for course in (('mondai',) if args.star_cues else ('mondai', 'choukai')):
        for path in sorted((DATA.parent / course).glob('*/lesson.json')):
            lesson = json.loads(path.read_text('utf-8'))
            lesson_id = str(int(lesson['id']))
            updated = False
            for section in lesson['sections']:
                if section.get('noAudio') or not section.get('script'):
                    continue
                lines = section['script']
                if args.star_cues and not any(line.get('sp') == '★' for line in lines):
                    continue
                track = section['track']
                audio = path.with_name(f'{track}.mp3')
                if not audio.is_file():
                    raise FileNotFoundError(audio)
                if args.star_cues:
                    boundaries = list(star_boundaries(section, audio))
                else:
                    cache = audio.with_suffix('.words.json')
                    words = json.loads(cache.read_text('utf-8')) if cache.is_file() else []
                    boundaries = list(numbered_boundaries(section, words, speech_spans(audio)))
                stats[course, 'tracks scanned'] += 1
                changed_lines = set()
                for i, cut in boundaries:
                    if cut is None:
                        stats[course, 'no isolated number'] += 1
                        print(f"No isolated number: {course}/{lesson_id}/{track} {lines[i]['part']}")
                        continue
                    old_end, old_start = lines[i - 1]['end'], lines[i]['start']
                    if old_end == cut and old_start == cut:
                        stats[course, 'already aligned'] += 1
                        continue
                    statements.append(timing_statement(course, lesson_id, int(section['no']), i, old_end, old_start, cut))
                    lines[i - 1]['end'] = lines[i]['start'] = cut
                    changed_lines.update((i - 1, i))
                    stats[course, 'boundaries fixed'] += 1
                    updated = True
                for i in changed_lines:
                    line = lines[i]
                    if line['end'] <= line['start'] or i and lines[i - 1]['start'] > line['start']:
                        raise ValueError(f'Invalid timing in {path} {track} line {i}')
            if updated:
                changes.append((path, lesson))
    for (course, item), count in sorted(stats.items()):
        print(f'{course}: {count} {item}')
    print(f'{len(changes)} lesson files affected')
    if args.apply and statements:
        for path, lesson in changes:
            path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
        sql_path = DATA.parent / ('star-cue-boundaries.sql' if args.star_cues else 'numbered-boundaries.sql')
        sql_path.write_text('BEGIN;\n' + ''.join(statements) + 'COMMIT;\n', 'utf-8')
        print(sql_path)


if __name__ == '__main__':
    main()
