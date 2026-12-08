"""Chuẩn bị dữ liệu một bài Nghe hiểu (Choukai Tasuku) cho trang /japanese/.

Ba bước, mỗi bước chạy lại được (bỏ qua nếu file đã có, trừ khi --force):
  1. audio  : WMA của sách -> MP3 (trình duyệt không phát được WMA)
  2. images : cắt hình bài tập từ PDF scan -> JPG
  3. align  : Whisper nghe file MP3, ghép với script trong lesson.json để lấy thời điểm từng câu

lesson.json (script có furigana, bài tập, đáp án) chép tay từ sách. Bước align chỉ ghi thêm "start"/"end" vào script.

  python -I tools/choukai/prepare.py 26 --book "C:/.../N4"
Cần: pip install pymupdf faster-whisper imageio-ffmpeg pykakasi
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
    segs, _ = model().transcribe(str(mp3), language='ja', word_timestamps=True, initial_prompt=prompt[:200],
                                 vad_filter=False, beam_size=1)
    words = [[w.word, round(w.start, 3), round(w.end, 3)] for seg in segs for w in seg.words]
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


def main():
    global ARGS
    p = argparse.ArgumentParser()
    p.add_argument('lesson')
    p.add_argument('--book', required=True, help='thư mục có Nghe hiểu.pdf và thư mục file nghe')
    p.add_argument('--steps', default='audio,images,align')
    p.add_argument('--model', default='small', help='model Whisper: small / medium / large-v3')
    p.add_argument('--force', action='store_true')
    ARGS = p.parse_args()
    out = DATA / ARGS.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    book = Path(ARGS.book)
    steps = ARGS.steps.split(',')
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
    print('xong')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
