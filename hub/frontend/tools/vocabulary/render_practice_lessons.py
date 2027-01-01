"""Render lesson practice clips with the same local Alpha voice as Lesson 33."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import sys

import lameenc

FRONTEND=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('model_dir',type=Path)
parser.add_argument('lessons',nargs='*',type=int)
parser.add_argument('--shard',type=int,default=0)
parser.add_argument('--shards',type=int,default=1)
args=parser.parse_args()
if not 0<=args.shard<args.shards:
    parser.error('Expected 0 <= shard < shards')
model_dir=args.model_dir.resolve()
lessons=args.lessons or range(34,41)
sys.argv=[sys.argv[0],str(model_dir)]
spec=importlib.util.spec_from_file_location('local_alpha',Path(__file__).with_name('alpha.py'))
alpha=importlib.util.module_from_spec(spec)
spec.loader.exec_module(alpha)

for lesson in lessons:
    words=json.loads((FRONTEND/f'src/japanese/practice-lessons/{lesson}.json').read_text('utf8'))
    count=0
    for word in words:
        if (word['id']-1)%args.shards!=args.shard:
            continue
        reading=re.sub(r'[～－～、].*$', '', word['reading']).strip()
        if not reading:
            reading=word['reading'].strip('～－')
        if word['word']=='浦島太郎':
            reading=word['word']
        sentences=[reading]
        for ruby, *_ in word['examples']:
            for written,spoken in [('方{かた}','かた'),('土{ど}','ど'),('四{よっ}日{か}','よっか')]:
                ruby=ruby.replace(written,spoken)
            sentences.append(re.sub(r'\{[^}]*\}', '', ruby))
        for clip,text in enumerate(sentences):
            count+=1
            variant='natural/' if re.search(r'(ます|です)か?[。？]?$',text) else ''
            target=FRONTEND/f'public/jp{lesson}/{variant}jf_alpha-{word["id"]}-{clip}.mp3'
            if target.is_file():continue
            samples=alpha.render_line(text.replace('星出彰彦','ほしであきひこ'))
            encoder=lameenc.Encoder()
            encoder.set_bit_rate(48)
            encoder.set_in_sample_rate(alpha.RATE)
            encoder.set_channels(1)
            encoder.set_quality(3)
            target.parent.mkdir(parents=True, exist_ok=True)
            temporary=target.with_suffix('.tmp')
            temporary.write_bytes(encoder.encode(samples.tobytes())+encoder.flush())
            temporary.replace(target)
    print(f'Lesson {lesson}: {count} clips for shard {args.shard+1}/{args.shards}',flush=True)
