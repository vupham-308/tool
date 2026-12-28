import unittest

from prepare import numbered_boundaries, star_cue_times


class NumberedTimingTest(unittest.TestCase):
    def test_star_cue_detector_requires_a_sustained_440_hz_tone(self):
        import numpy as np

        samples = np.zeros(3 * 16000)
        for start, end, freq in [(0.5, 0.56, 440), (1.0, 1.32, 440), (2.0, 2.32, 520)]:
            start, end = round(start * 16000), round(end * 16000)
            samples[start:end] = .1 * np.sin(2 * np.pi * freq * np.arange(end - start) / 16000)
        cues = star_cue_times(samples)
        self.assertEqual(len(cues), 1)
        self.assertAlmostEqual(cues[0], 1.0, places=1)

    def test_number_two_belongs_to_the_next_question(self):
        section = {'track': 'CD21', 'script': [
            {'part': '1)', 'start': 18.81, 'end': 25.91},
            {'part': '2)', 'start': 25.91, 'end': 28.23},
            {'part': '2)', 'start': 28.23, 'end': 30.69},
        ]}
        spans = [(19.19, 22.26), (24.43, 24.68), (25.9, 28.47)]
        words = [['に', 21.38, 21.56], ['2', 24.28, 24.64]]
        self.assertEqual(list(numbered_boundaries(section, words, spans)), [(1, 24.33)])
        section['script'][0]['end'] = section['script'][1]['start'] = 24.33
        self.assertEqual(list(numbered_boundaries(section, words, spans)), [(1, 24.33)])

    def test_keeps_a_number_even_when_a_phone_rings_before_the_answer(self):
        section = {'track': 'CD24', 'script': [
            {'part': '2)', 'start': 31.45, 'end': 43.03},
            {'part': '3)', 'start': 43.03, 'end': 43.39},
        ]}
        spans = [(32.84, 34.06), (36.13, 36.54), (37.63, 38.70), (42.67, 42.94)]
        self.assertEqual(list(numbered_boundaries(section, [['3', 36.10, 36.46]], spans)), [(1, 36.03)])

    def test_does_not_move_a_part_without_a_spoken_number(self):
        section = {'track': 'A-05', 'script': [
            {'part': '(1)', 'start': 55.83, 'end': 64.25},
            {'part': '(2)', 'start': 64.25, 'end': 68.15},
        ]}
        self.assertEqual(list(numbered_boundaries(section, [['に', 64.8, 65.3]],
            [(61.72, 63.23), (64.61, 65.19), (65.68, 67.69)])), [(1, None)])
