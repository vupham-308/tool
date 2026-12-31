"""Local Kokoro worker. Reads one JSON request per line and returns WAV plus timing."""
import base64
from functools import lru_cache
import io
import json
import os
from pathlib import Path
import re
import sys
import wave

import numpy as np
import onnxruntime as ort
from kokoro_onnx import Kokoro
from misaki.cutlet import Cutlet

model_dir = Path(sys.argv[1])
options = ort.SessionOptions()
options.intra_op_num_threads = int(os.environ.get('ALPHA_THREADS', '4'))
session = ort.InferenceSession(str(model_dir / 'kokoro-v1.0.onnx'), sess_options=options)
model = Kokoro.from_session(session, str(model_dir / 'voices-v1.0.bin'))
g2p = Cutlet()
RATE = 24000
PUNCTUATION = re.compile(r'[、，,。．.!！?？]+')
JAPANESE = re.compile(r'[ぁ-ヿ一-龯々]')

def silence(seconds):
    return np.zeros(round(RATE * seconds), dtype='<i2')

def pause_after(mark):
    if any(char in mark for char in '。．.!！?？'):
        return .56
    return .20

def phrases(text):
    start = 0
    for match in PUNCTUATION.finditer(text):
        phrase = text[start:match.end()].strip()
        if JAPANESE.search(phrase):
            yield phrase, pause_after(match.group())
        start = match.end()
    ending = text[start:].strip()
    if JAPANESE.search(ending):
        yield ending, 0

def render_phrase(text):
    if text.endswith('か。'):
        text = text[:-1] + '？'
    if not PUNCTUATION.fullmatch(text[-1]):
        text += '。'
    for written, reading in [('非常口', 'ひじょうぐち'), ('日本語', 'にほんご'), ('何か', 'なにか')]:
        text = text.replace(written, reading)
    phonemes = g2p(text)[0]
    phonemes = re.sub(r'(ma|de)sɨ(?= ka\?$|\.$)', r'\1s', phonemes)
    samples, _ = model.create(phonemes, 'jf_alpha', speed=1, is_phonemes=True)
    return (np.clip(samples, -1, 1) * 30000).astype('<i2')

@lru_cache(maxsize=768)
def render_line(text):
    parts = list(phrases(text))
    if not parts:
        return silence(.25)
    if len(parts) == 1:
        return render_phrase(parts[0][0])
    chunks = []
    for index, (phrase, pause) in enumerate(parts):
        chunks.append(render_phrase(phrase))
        if index < len(parts) - 1:
            chunks.append(silence(pause))
    return np.concatenate(chunks)

def gap_after_line(text):
    mark = PUNCTUATION.search(text.rstrip()[-1:])
    return pause_after(mark.group()) if mark else .39

def render(lines):
    output = io.BytesIO()
    timing = []
    cursor = 0
    with wave.open(output, 'wb') as wav:
        wav.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        for text in lines:
            samples = render_line(text)
            gap = silence(gap_after_line(text))
            wav.writeframes(samples.tobytes())
            wav.writeframes(gap.tobytes())
            timing.append([cursor / RATE, (cursor + len(samples) + len(gap)) / RATE])
            cursor += len(samples) + len(gap)
    return {'audio': base64.b64encode(output.getvalue()).decode('ascii'), 'timing': timing}

if __name__ == '__main__':
    for request in sys.stdin:
        try:
            result = render(json.loads(request))
        except Exception as error:
            print(str(error), file=sys.stderr)
            result = {'error': 'Alpha could not read this text'}
        print(json.dumps(result), flush=True)
