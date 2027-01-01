"""Render lesson practice clips with the same local Alpha voice as Lesson 33."""
import importlib.util
import json
from pathlib import Path
import re
import sys

import lameenc

FRONTEND=Path(__file__).resolve().parents[2]
model_dir=Path(sys.argv[1]).resolve()
lessons=list(map(int,sys.argv[2:])) or range(34,41)
sys.argv=[sys.argv[0],str(model_dir)]
spec=importlib.util.spec_from_file_location('local_alpha',Path(__file__).with_name('alpha.py'))
alpha=importlib.util.module_from_spec(spec)
spec.loader.exec_module(alpha)

for lesson in lessons:
    words=json.loads((FRONTEND/f'src/japanese/practice-lessons/{lesson}.json').read_text('utf8'))
    for word in words:
        reading=re.sub(r'[～－～、].*$', '', word['reading']).strip()
        if not reading:
            reading=word['reading'].strip('～－')
        sentences=[reading]+[re.sub(r'\{[^}]*\}', '', ex[0]) for ex in word['examples']]
        for clip,text in enumerate(sentences):
            variant='natural/' if re.search(r'(ます|です)か?[。？]?$',text) else ''
            target=FRONTEND/f'public/jp{lesson}/{variant}jf_alpha-{word["id"]}-{clip}.mp3'
            if target.is_file():continue
            samples=alpha.render_line(text)
            encoder=lameenc.Encoder()
            encoder.set_bit_rate(48)
            encoder.set_in_sample_rate(alpha.RATE)
            encoder.set_channels(1)
            encoder.set_quality(3)
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(encoder.encode(samples.tobytes())+encoder.flush())
    print(f'Lesson {lesson}: {len(words)*6} clips',flush=True)
