"""Chuẩn bị dữ liệu một bài Nghe hiểu (Choukai Tasuku) cho trang /japanese/.

Ba bước, mỗi bước chạy lại được (bỏ qua nếu file đã có, trừ khi --force):
  1. audio  : WMA của sách -> MP3 (trình duyệt không phát được WMA)
  2. images : cắt hình bài tập từ PDF scan -> JPG
  3. align  : Whisper nghe file MP3, ghép với script trong lesson.json để lấy thời điểm từng câu

lesson.json (script có furigana, bài tập, đáp án) chép tay từ sách. Bước align chỉ ghi thêm "start"/"end" vào script.

  4. upload : đẩy cả data/choukai lên R2 (bucket của file-transfer, thư mục library/japanese/choukai/);
              trang web bản build đọc ở đó qua /file-transfer/api/library/... Khoá R2_* lấy từ biến môi trường
              hoặc file-transfer/backend/.env. Token cần quyền Object Read & Write cho bucket.

  python -I tools/choukai/prepare.py 26 --book "C:/.../N4"
  python -I tools/choukai/prepare.py 26 --steps upload
Cần: pip install pymupdf faster-whisper imageio-ffmpeg pykakasi boto3
"""
import argparse
import difflib
import json
import re
import subprocess
import sys
from pathlib import Path

DATA = Path(__file__).resolve().parents[2] / 'japanese' / 'data' / 'choukai'
CD_DIR = {'A': 'Minna Choukai 26 - 34', 'B': 'Minna Choukai 35 - 42', 'C': 'Minna Choukai 43 - 50'}
AUDIO_ROOT = 'File nghe sách nghe hiểu Choukai Tasuku'
PDF_NAME = 'Nghe hiểu.pdf'

# Vùng cắt hình (đơn vị point của trang PDF 479 x 697): {bài: {tên file: (trang, x0, y0, x1, y1)}}
CROPS = {
    '26': {
        'ex1.jpg': (2, 58, 172, 474, 404),
        'ex3.jpg': (3, 50, 98, 474, 178),
        'ex4.jpg': (3, 52, 402, 330, 662),
    },
    '27': {
        'ex1.jpg': (4, 50, 118, 470, 432),
        'ex3.jpg': (5, 45, 172, 472, 230),
    },
    '28': {
        'ex1.jpg': (6, 54, 112, 470, 248),
        'ex2.jpg': (6, 44, 362, 470, 676),
        'ex4.jpg': (7, 268, 558, 462, 672),
    },
    '29': {
        'ex1.jpg': (8, 54, 112, 470, 314),
        'ex2.jpg': (8, 54, 382, 470, 594),
        'ex4.jpg': (9, 38, 164, 470, 377),
        'ex5.jpg': (9, 40, 556, 422, 624),
    },
    '30': {
        'ex1.jpg': (10, 60, 214, 356, 416),
        'ex2.jpg': (10, 60, 464, 326, 638),
        'ex3.jpg': (11, 298, 162, 462, 295),
        'ex4.jpg': (11, 40, 398, 465, 662),
    },
}

FURI = re.compile(r'\{([^|{}]+)\|([^{}]+)\}')


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def find_wma(book: Path, track: str) -> Path:
    cd, num = track.split('-')
    folder = book / AUDIO_ROOT / CD_DIR[cd]
    hits = [p for p in folder.glob(f'{int(num):02d} *.wma') if not p.name.startswith('._')]
    if not hits:
        raise SystemExit(f'Không thấy file nghe {track} trong {folder}')
    return hits[0]


def step_audio(lesson, out: Path, book: Path, force: bool):
    for s in lesson['sections']:
        dst = out / f"{s['track']}.mp3"
        if dst.exists() and not force:
            continue
        src = find_wma(book, s['track'])
        print('audio', src.name, '->', dst.name)
        subprocess.run([ffmpeg(), '-y', '-loglevel', 'error', '-i', str(src), '-ac', '1', '-b:a', '96k', str(dst)], check=True)


def step_images(lesson_id, out: Path, book: Path, force: bool):
    import pymupdf
    crops = CROPS.get(lesson_id, {})
    if not crops:
        return
    doc = pymupdf.open(book / PDF_NAME)
    for name, (page, *box) in crops.items():
        dst = out / name
        if dst.exists() and not force:
            continue
        print('image', name)
        doc[page - 1].get_pixmap(dpi=200, clip=pymupdf.Rect(*box)).save(dst, jpg_quality=82)


# ---------------- align ----------------
def to_hira(s: str) -> str:
    return ''.join(chr(ord(c) - 0x60) if 'ァ' <= c <= 'ヶ' else c for c in s)


KEEP = re.compile(r'[ぁ-ゖー0-9a-z]')
DIGITS = str.maketrans('０１２３４５６７８９', '0123456789')


def norm(s: str) -> str:
    """Chỉ giữ kana (về hiragana), số, chữ la-tinh: để so chữ đọc của sách với chữ Whisper nghe được."""
    return ''.join(c for c in to_hira(s.lower().translate(DIGITS)) if KEEP.match(c))


_kks = None


def reading(text: str) -> str:
    """Cách đọc của một câu Whisper trả về (chữ Hán -> hiragana)."""
    global _kks
    if _kks is None:
        import pykakasi
        _kks = pykakasi.kakasi()
    return ''.join(x['hira'] for x in _kks.convert(text))


def line_reading(t: str) -> str:
    """Cách đọc của một câu trong sách: dùng furigana của sách, phần còn lại (số...) cho pykakasi."""
    parts, last = [], 0
    for m in FURI.finditer(t):
        parts.append(reading(t[last:m.start()]))
        parts.append(m.group(2))
        last = m.end()
    parts.append(reading(t[last:]))
    return ''.join(parts)


def transcribe(mp3: Path, prompt: str, model):
    """Whisper nghe một file: [[chữ, bắt đầu, kết thúc]] theo từng từ. Lưu cạnh file MP3 (*.words.json) để chạy lại nhanh."""
    cache = mp3.with_suffix('.words.json')
    if cache.exists():
        return json.loads(cache.read_text('utf-8'))
    def run(**kw):
        segs, _ = model().transcribe(str(mp3), language='ja', word_timestamps=True, vad_filter=False, beam_size=1,
                                     condition_on_previous_text=False, **kw)
        return [[w.word, round(w.start, 3), round(w.end, 3)] for seg in segs for w in seg.words]

    words = run(initial_prompt=prompt[:200])
    # Whisper đôi khi bỏ qua cả một đoạn hội thoại: nghe lại riêng những khoảng trống dài
    gaps = [(a[2], b[1]) for a, b in zip(words, words[1:]) if b[1] - a[2] > 6]
    for s, e in gaps:
        extra = [w for w in run(clip_timestamps=[s, e]) if s - 0.5 <= w[1] <= e + 0.5]
        if extra:
            print(f'  {mp3.stem}: nghe lại {s:.0f}–{e:.0f}s, thêm {len(extra)} từ')
            words = sorted(words + extra, key=lambda w: w[1])
    cache.write_text(json.dumps(words, ensure_ascii=False), 'utf-8')
    return words


def heard_chars(words):
    """[(ký tự đã chuẩn hoá, bắt đầu, kết thúc)]: thời gian mỗi từ chia đều cho các ký tự."""
    out = []
    for text, s, e in words:
        r = norm(reading(text))
        if not r:
            continue
        step = (e - s) / len(r)
        out += [(c, s + i * step, s + (i + 1) * step) for i, c in enumerate(r)]
    return out


def align_section(sec, words):
    lines = sec['script']
    reads = [norm(line_reading(l['t'])) for l in lines]
    book = ''.join(reads)
    owner = [i for i, r in enumerate(reads) for _ in r]
    heard = heard_chars(words)
    sm = difflib.SequenceMatcher(None, book, ''.join(c for c, _, _ in heard), autojunk=False)
    hit = {}  # vị trí ký tự trong sách -> (start, end)
    for a, b, n in sm.get_matching_blocks():
        for k in range(n):
            hit[a + k] = heard[b + k][1:]
    print(f"  {sec['track']}: khớp {len(hit)}/{len(book)} ký tự ({len(hit) / max(1, len(book)):.0%})")
    starts, ends = [None] * len(lines), [None] * len(lines)
    for pos, (s, e) in sorted(hit.items()):
        i = owner[pos]
        if starts[i] is None:
            starts[i] = s
        ends[i] = e
    # Câu không khớp được chữ nào: chen vào giữa câu trước và câu sau
    total = heard[-1][2] if heard else 0
    for i in range(len(lines)):
        if starts[i] is None:
            prev = next((ends[j] for j in range(i - 1, -1, -1) if ends[j] is not None), 0)
            starts[i] = prev
            ends[i] = next((starts[j] for j in range(i + 1, len(lines)) if starts[j] is not None), total)
            lines[i]['guess'] = True
        else:
            lines[i].pop('guess', None)
    for i, l in enumerate(lines):
        l['start'] = round(max(0, starts[i] - 0.15), 2)
        # Câu kéo dài tới khi câu sau bắt đầu (gồm cả khoảng lặng), câu cuối tới hết tiếng
        l['end'] = round(starts[i + 1] - 0.15 if i + 1 < len(lines) else ends[i] + 0.4, 2)


def step_align(lesson, out: Path, force: bool):
    todo = [s for s in lesson['sections'] if force or not all('start' in l for l in s['script'])]
    # Pha 1: Whisper nghe hết các track. Pha 2 mới nạp pykakasi: máy ít RAM trống thì nạp cả hai cùng lúc dễ hết bộ nhớ.
    holder = {}

    def model():
        if 'm' not in holder:
            from faster_whisper import WhisperModel
            holder['m'] = WhisperModel(ARGS.model, device='cpu', compute_type='int8', cpu_threads=2)
        return holder['m']

    words = {}
    for sec in todo:
        print('nghe', sec['track'])
        words[sec['track']] = transcribe(out / f"{sec['track']}.mp3", FURI.sub(r'\1', sec['script'][0]['t']), model)
    holder.clear()
    import gc
    gc.collect()
    for sec in todo:
        align_section(sec, words[sec['track']])


R2_PREFIX = 'library/japanese/choukai/'
ENV_FILE = Path(__file__).resolve().parents[4] / 'file-transfer' / 'backend' / '.env'
TYPES = {'.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png'}


def r2_settings():
    """R2_* như của file-transfer: lấy từ biến môi trường, thiếu thì đọc file-transfer/backend/.env."""
    import os
    env = {}
    if ENV_FILE.exists():
        for line in ENV_FILE.read_text('utf-8').splitlines():
            k, sep, v = line.strip().partition('=')
            if sep and not k.startswith('#'):
                env[k.strip()] = v.strip().strip('"\'')
    need = ['R2_ACCOUNT_ID', 'R2_BUCKET', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY']
    cfg = {k: os.environ.get(k) or env.get(k) for k in need}
    missing = [k for k, v in cfg.items() if not v]
    if missing:
        raise SystemExit('Thiếu ' + ', '.join(missing) + f' (đặt biến môi trường hoặc điền vào {ENV_FILE})')
    return cfg


def step_upload(force: bool):
    """Đẩy cả thư mục data/choukai (mọi bài + index.json) lên R2: <bucket>/library/japanese/choukai/. Bỏ qua file không đổi."""
    import hashlib
    import boto3
    from botocore.exceptions import ClientError
    cfg = r2_settings()
    s3 = boto3.client('s3', endpoint_url=f"https://{cfg['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                      aws_access_key_id=cfg['R2_ACCESS_KEY_ID'], aws_secret_access_key=cfg['R2_SECRET_ACCESS_KEY'],
                      region_name='auto')
    sent = kept = 0
    for f in sorted(DATA.rglob('*')):
        if not f.is_file() or f.name.endswith('.words.json') or f.name.startswith('.'):
            continue  # .words.json: kết quả Whisper để align lại, trang web không dùng
        key = R2_PREFIX + f.relative_to(DATA).as_posix()
        body = f.read_bytes()
        md5 = hashlib.md5(body).hexdigest()
        if not force:
            try:
                if s3.head_object(Bucket=cfg['R2_BUCKET'], Key=key)['ETag'].strip('"') == md5:
                    kept += 1
                    continue
            except ClientError:
                pass
        print('upload', key)
        s3.put_object(Bucket=cfg['R2_BUCKET'], Key=key, Body=body,
                      ContentType=TYPES.get(f.suffix.lower(), 'application/octet-stream'),
                      CacheControl='public, max-age=3600')
        sent += 1
    print(f'R2: tải lên {sent} file, giữ nguyên {kept} file')


def main():
    global ARGS
    p = argparse.ArgumentParser()
    p.add_argument('lesson')
    p.add_argument('--book', help='thư mục có Nghe hiểu.pdf và thư mục file nghe (cần cho audio, images)')
    p.add_argument('--steps', default='audio,images,align', help='audio,images,align,upload')
    p.add_argument('--model', default='small', help='model Whisper: small / medium / large-v3')
    p.add_argument('--force', action='store_true')
    ARGS = p.parse_args()
    out = DATA / ARGS.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    steps = ARGS.steps.split(',')
    if ('audio' in steps or 'images' in steps) and not ARGS.book:
        raise SystemExit('Bước audio/images cần --book')
    book = Path(ARGS.book) if ARGS.book else None
    if 'audio' in steps:
        step_audio(lesson, out, book, ARGS.force)
    if 'images' in steps:
        step_images(ARGS.lesson, out, book, ARGS.force)
    if 'align' in steps:
        step_align(lesson, out, ARGS.force)
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
    # Danh sách bài cho trang web
    idx = []
    for d in sorted(DATA.iterdir()):
        f = d / 'lesson.json'
        if f.exists():
            l = json.loads(f.read_text('utf-8'))
            idx.append({'id': l['id'], 'title': l['title'], 'sections': len(l['sections'])})
    (DATA / 'index.json').write_text(json.dumps(idx, ensure_ascii=False, indent=1), 'utf-8')
    if 'upload' in steps:
        step_upload(ARGS.force)
    print('xong')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
