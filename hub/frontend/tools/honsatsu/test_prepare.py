"""Book-free checks for publishing timings and the short-response alignment fallback."""
import copy
import importlib.util
import json
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('honsatsu_prepare', Path(__file__).with_name('prepare.py'))
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class PrepareTest(unittest.TestCase):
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
