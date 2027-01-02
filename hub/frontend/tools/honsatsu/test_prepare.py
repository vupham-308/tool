"""Book-free checks for publishing timings and the short-response alignment fallback."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('honsatsu_prepare', Path(__file__).with_name('prepare.py'))
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class PrepareTest(unittest.TestCase):
    def test_transcribed_prompt_is_public_but_grading_notes_stay_in_db_key(self):
        notes = {'0': 'Private explanation for the reference answer.'}
        lesson = {'sections': [{'no': 1, 'fields': [{'type': 'text'}],
                               'items': [{'prompt': '', 'gradingPrompt': 'ニュース（　）見ません。',
                                          'answer': ['しか'], 'particleNotes': notes}]}]}
        public_item = prepare.ck.public_lesson(lesson)['sections'][0]['items'][0]
        self.assertEqual(public_item['gradingPrompt'], 'ニュース（　）見ません。')
        self.assertNotIn('answer', public_item)
        self.assertNotIn('particleNotes', public_item)
        _, items, _ = next(prepare.ck.db_rows(lesson))
        self.assertEqual(items[0]['particleNotes'], notes)

    def test_workbook_coordinates_are_applied_idempotently_and_published(self):
        lesson = {'id': '26', 'sections': []}
        self.assertTrue(prepare.workbook_layout(lesson))
        self.assertFalse(prepare.workbook_layout(lesson))
        public = prepare.ck.public_lesson(lesson)
        self.assertEqual(public['workbook'], lesson['workbook'])
        pages = public['workbook']['pages']
        self.assertEqual(sum(p['tab'] == 'practice' for p in pages), 2)
        self.assertEqual(sum(len(p['slots']) for p in pages), 55)
        self.assertFalse(prepare.workbook_layout({'id': '99', 'sections': []}))

    def test_installed_workbook_rejects_missing_or_duplicate_answer_fields(self):
        path = prepare.DATA / '27' / 'lesson.json'
        if not path.exists():
            self.skipTest('Local textbook data not installed')
        lesson = json.loads(path.read_text('utf-8'))
        prepare.validate(lesson, path.parent, assets=True)
        duplicate = copy.deepcopy(lesson)
        duplicate['workbook']['pages'][0]['slots'].append(copy.deepcopy(duplicate['workbook']['pages'][0]['slots'][0]))
        with self.assertRaisesRegex(AssertionError, 'Duplicate workbook answer'):
            prepare.validate(duplicate, path.parent)
        missing = copy.deepcopy(lesson)
        missing['workbook']['pages'][0]['slots'].pop()
        with self.assertRaisesRegex(AssertionError, 'Workbook answer coverage mismatch'):
            prepare.validate(missing, path.parent)

    def test_new_lessons_preserve_book_structure_private_answers_and_public_dialogue_times(self):
        for lid, start, tasks, mondai_count in [('35', 97, 64, 8), ('36', 109, 44, 7)]:
            path = prepare.DATA / lid / 'lesson.json'
            if not path.exists():
                continue
            with self.subTest(lesson=lid):
                lesson = json.loads(path.read_text('utf-8'))
                self.assertEqual(lesson['source']['pdfPages'], list(range(start, start + 8)))
                self.assertEqual(sum(len(s['items']) for s in lesson['sections']), tasks)
                self.assertEqual(len([s for s in lesson['sections'] if s['kind'] == 'roleplay']), 3)
                self.assertEqual(len([s for s in lesson['sections'] if s['slug'].startswith('b')]), 7)
                source = json.loads((prepare.DATA.parent / 'mondai' / lid / 'lesson.json').read_text('utf-8'))
                self.assertEqual(sum(len(s['items']) for s in source['sections']), mondai_count)
                public = prepare.ck.public_lesson(lesson)
                dialogue = next(s for s in public['sections'] if s['kind'] == 'dialogue')
                self.assertTrue(dialogue['publishTiming'])
                for i, line in enumerate(dialogue['script']):
                    self.assertGreater(line['end'], line['start'])
                    if i:
                        self.assertEqual(dialogue['script'][i - 1]['end'], line['start'])
                for section in public['sections']:
                    self.assertTrue(all('answer' not in item for item in section['items']))

    def test_lesson_range_is_inclusive_and_rejects_invalid_or_reversed_ranges(self):
        self.assertEqual(prepare.lesson_ids('34'), ['34'])
        self.assertEqual(prepare.lesson_ids('26-28'), ['26', '27', '28'])
        for value in ['33-26', '25-34', '26-51', '26,33', '../26', '26-33-extra']:
            with self.assertRaises(ValueError):
                prepare.lesson_ids(value)

    def test_passage_words_and_dialogue_share_vocabulary_without_publishing_answers(self):
        dialogue = {'script': [{'t': 'Example audio'}], 'items': []}
        passage = {'passage': 'Example reading', 'items': [{'answer': ['private']}]}
        lesson = {'id': '99', 'sections': [dialogue, passage]}
        marks = [[0, 7, 'example', 'example']]
        def mark(lines, *args):
            self.assertEqual([line['t'] for line in lines], ['Example audio', 'Example reading'])
            for line in lines:
                line['w'] = marks
            return {'example': {'r': 'example', 'vi': 'ví dụ'}}
        with patch.object(prepare.ck, 'mark_words', side_effect=mark):
            prepare.mark_lesson_words(lesson)
        self.assertEqual(dialogue['script'][0]['w'], marks)
        self.assertEqual(passage['passageWords'], marks)
        exported = prepare.ck.public_lesson(lesson)
        self.assertEqual(exported['sections'][1]['passageWords'], marks)
        self.assertIn('example', exported['words'])
        self.assertNotIn('answer', exported['sections'][1]['items'][0])

    def test_inline_width_metadata_survives_public_export_without_answer_keys(self):
        lesson = {'sections': [{'fields': [{'type': 'text'}, {'type': 'text'}], 'items': [
            {'prompt': '（　）あとで、（　）。', 'answer': ['{図書館|としょかん}へ', 'もどりました／べつのこたえ']}
        ]}]}
        self.assertTrue(prepare.inline_widths(lesson))
        self.assertFalse(prepare.inline_widths(lesson))
        public = prepare.ck.public_lesson(lesson)['sections'][0]['items'][0]
        self.assertEqual(public['answerWidths'], [4.5, 6.5])
        self.assertNotIn('answer', public)

    def test_public_recording_times_are_opt_in_and_never_publish_answer_keys(self):
        section = {'kind': 'dialogue', 'items': [{'answer': ['private']}],
                   'script': [{'t': 'Example', 'start': 1, 'end': 3}]}
        lesson = {'sections': [copy.deepcopy(section), {**copy.deepcopy(section), 'publishTiming': True}]}
        result = prepare.ck.public_lesson(lesson)
        self.assertNotIn('start', result['sections'][0]['script'][0])
        self.assertEqual(result['sections'][1]['script'][0]['start'], 1)
        self.assertNotIn('answer', result['sections'][1]['items'][0])
        self.assertEqual(lesson['sections'][0]['items'][0]['answer'], ['private'])

    def test_short_reply_uses_recognized_speech_start_instead_of_skipping_the_reply(self):
        section = {'script': [{'t': 'Previous.', 'start': 0, 'end': 5},
                              {'t': 'ええ。確認します。', 'start': 5, 'end': 8}]}
        prepare.align_response_starts(section, [['はい。', 4.2, 4.6], ['確認', 5.1, 5.4]])
        self.assertEqual(section['script'][1]['start'], 4.05)
        self.assertEqual(section['script'][0]['end'], 4.05)

    def test_installed_dialogue_has_published_timing_for_every_line(self):
        path = prepare.DATA / '34' / 'lesson.json'
        if not path.exists():
            self.skipTest('Local textbook data not installed')
        lesson = json.loads(path.read_text('utf-8'))
        section = next(s for s in lesson['sections'] if s['kind'] == 'dialogue')
        self.assertTrue(section['publishTiming'])
        for i, line in enumerate(section['script']):
            self.assertGreater(line['end'], line['start'])
            if i:
                self.assertEqual(section['script'][i-1]['end'], line['start'])
        exported = next(s for s in prepare.ck.public_lesson(lesson)['sections'] if s['kind'] == 'dialogue')
        self.assertEqual(exported['script'][0]['start'], section['script'][0]['start'])


if __name__ == '__main__':
    unittest.main()
