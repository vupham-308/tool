"""Chuẩn bị dữ liệu một bài Nghe hiểu (Choukai Tasuku) cho trang /japanese/.

Ba bước, mỗi bước chạy lại được (bỏ qua nếu file đã có, trừ khi --force):
  1. audio  : WMA của sách -> MP3 (trình duyệt không phát được WMA)
  2. images : cắt hình bài tập từ PDF scan -> JPG
  3. align  : Whisper nghe file MP3, ghép với script trong lesson.json để lấy thời điểm từng câu

lesson.json (script có furigana, bài tập, đáp án) chép tay từ sách. Bước align chỉ ghi thêm "start"/"end" vào script.

  4. upload : đẩy cả data/choukai lên R2 (bucket của file-transfer, thư mục library/japanese/choukai/);
              trang web bản build đọc ở đó qua link ký sẵn của service japanese (/japanese/api/library/sign). Khoá R2_* lấy từ biến môi trường
              hoặc file-transfer/backend/.env. Token cần quyền Object Read & Write cho bucket.
              lesson.json đưa lên R2 KHÔNG có đáp án (trừ câu ví dụ) và KHÔNG có thời điểm từng câu: hai thứ đó chỉ nằm trong
              database của service japanese (bảng jp_key, jp_timing), server chấm bài. Bước upload tự chạy bước db.
  6. db     : ghi japanese/data/choukai.sql (mọi bài trong data/choukai): đáp án -> jp_key (luôn ghi đè), thời điểm câu
              -> jp_timing (chỉ thêm bài/mục chưa có, để giữ phần admin đã chỉnh trên trang; --force thì ghi đè). Chạy trên VPS:
                docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < choukai.sql

  5. words  : tách từ từng câu script (fugashi + UniDic), ghép nghĩa tiếng Việt từ vocab-vi.json (cạnh file này) rồi
              ghi vào lesson.json: "words" {từ: {r, pos, vi}} và mỗi câu "w" [[đầu, cuối, từ, cách đọc], ...] (vị trí
              tính trên chữ không furigana). Từ chưa có nghĩa ghi vào vocab-todo.json, không gạch chân trên trang.
              Trong vocab-vi.json: "từ": "nghĩa", "26:từ": nghĩa riêng cho bài 26, "-" = không gạch chân (tên riêng…).

  python -I tools/choukai/prepare.py 26 --book "C:/.../N4"
  python -I tools/choukai/prepare.py 26 --steps words
  python -I tools/choukai/prepare.py 26 --steps upload      (cũng ghi choukai.sql)
  python -I tools/choukai/prepare.py 26 --steps db          (chỉ ghi choukai.sql)
Cần: pip install pymupdf faster-whisper imageio-ffmpeg pykakasi boto3 fugashi unidic-lite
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
    '31': {
        'ex2.jpg': (12, 50, 292, 472, 658),
        'ex3.jpg': (13, 48, 52, 392, 346),
        'ex4.jpg': (13, 45, 395, 472, 660),
    },
    '33': {
        'ex1.jpg': (16, 60, 122, 470, 330),
        'ex2.jpg': (16, 55, 425, 470, 660),
        'ex4.jpg': (17, 45, 328, 472, 650),
    },
    '34': {
        'ex1.jpg': (18, 45, 112, 472, 388),
        'ex2.jpg': (18, 55, 462, 474, 658),
        'ex3.jpg': (19, 45, 98, 472, 468),
    },
    '32': {
        'ex2.jpg': (14, 45, 413, 472, 660),
        'ex3.jpg': (15, 38, 138, 470, 455),
        'ex4.jpg': (15, 45, 495, 472, 658),
    },
    '35': {
        'ex1.jpg': (20, 45, 125, 472, 474),
        'ex2.jpg': (20, 45, 500, 472, 642),
        'ex4.jpg': (21, 45, 396, 472, 664),
    },
    '36': {
        'ex1.jpg': (22, 45, 130, 472, 328),
        'ex2.jpg': (22, 45, 428, 472, 664),
        'ex3.jpg': (23, 45, 163, 472, 396),
        'ex4.jpg': (23, 45, 445, 472, 605),
    },
    '37': {
        'ex2.jpg': (24, 45, 478, 472, 684),
        'ex3.jpg': (25, 45, 62, 400, 405),
        'ex4.jpg': (25, 45, 386, 325, 658),
    },
    '40': {
        'ex2.jpg': (30, 60, 290, 470, 684),
        'ex3.jpg': (31, 38, 125, 462, 362),
    },
    '46': {
        'ex1.jpg': (42, 60, 207, 472, 558),
    },
    '48': {
        'ex1.jpg': (46, 60, 242, 472, 305),
    },
    '49': {
        'ex4.jpg': (49, 45, 48, 472, 248),
        'ex5.jpg': (49, 45, 366, 472, 660),
    },
    '50': {
        'ex1.jpg': (50, 60, 180, 472, 354),
        'ex4.jpg': (51, 45, 400, 472, 598),
    },
    '38': {
        'ex2.jpg': (26, 45, 325, 400, 664),
        'ex4.jpg': (27, 45, 248, 472, 504),
    },
    '39': {
        'ex2.jpg': (28, 45, 347, 472, 648),
        'ex3.jpg': (29, 45, 55, 472, 390),
        'ex4.jpg': (29, 45, 440, 472, 622),
    },
    '41': {
        'ex1.jpg': (32, 45, 100, 470, 398),
        'ex3.jpg': (33, 45, 98, 470, 363),
        'ex4.jpg': (33, 45, 455, 470, 680),
    },
    '42': {
        'ex1.jpg': (34, 45, 222, 472, 658),
        'ex2.jpg': (35, 45, 108, 472, 312),
    },
    '43': {
        'ex2.jpg': (36, 65, 312, 478, 660),
        'ex3.jpg': (37, 45, 104, 472, 344),
        'ex4.jpg': (37, 40, 398, 460, 572),
    },
    '44': {
        'ex1.jpg': (38, 60, 112, 472, 292),
        'ex3.jpg': (39, 45, 46, 410, 134),
        'ex4.jpg': (39, 45, 310, 472, 400),
        'ex5.jpg': (39, 45, 450, 390, 516),
    },
    '45': {
        'ex1.jpg': (40, 60, 132, 470, 418),
        'ex2.jpg': (40, 60, 568, 472, 643),
        'ex3.jpg': (41, 40, 143, 472, 327),
        'ex4.jpg': (41, 45, 528, 472, 646),
    },
    '47': {
        'ex1.jpg': (44, 60, 139, 472, 334),
        'ex2.jpg': (44, 140, 392, 300, 568),
        'ex4.jpg': (45, 45, 396, 472, 676),
    },
}

FURI = re.compile(r'\{([^|{}]+)\|([^{}]+)\}')
HERE = Path(__file__).resolve().parent


def ffmpeg():
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def find_wma(book: Path, track: str) -> Path:
    cd, num = track.split('-')
    folder = book / AUDIO_ROOT / CD_DIR[cd]
    hits = [p for p in folder.glob(f'{int(num):02d} *.wma') if not p.name.startswith('._')]
    if not hits:
        return None
    return hits[0]


def step_audio(lesson, out: Path, book: Path, force: bool):
    for s in lesson['sections']:
        dst = out / f"{s['track']}.mp3"
        if dst.exists() and not force:
            continue
        src = find_wma(book, s['track'])
        if src is None:
            # Bộ file nghe thiếu vài track (A-24, A-36): bài đó chỉ có script, đánh dấu noAudio trong lesson.json
            print('  ! không có file nghe', s['track'], '-> cần "noAudio": true trong lesson.json')
            continue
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


PART_NUMBER = re.compile(r'(?:([1-9])\)|\(([1-9])\))')
NUMBER_READINGS = ('いち', 'に', 'さん', 'よん し', 'ご', 'ろく', 'なな しち', 'はち', 'きゅう')
# Some introductions say 「一番」 and then 「一」. These tracks have two isolated ones.
NUMBER_ONSETS = {
    ('CD23', 1): 5.87,
    ('CD26', 1): 5.91,
    ('CD59', 1): 5.66,
    ('CD72', 1): 2.05,  # the telephone rings before the first reply
}


def speech_spans(mp3):
    """Speech spans from 10 ms RMS frames. Join gaps inside a syllable, keep pauses between utterances."""
    import numpy as np
    from faster_whisper.audio import decode_audio

    samples = decode_audio(str(mp3))
    frames = samples[:len(samples) // 160 * 160].reshape(-1, 160)
    if not len(frames):
        return []
    db = 20 * np.log10(np.sqrt((frames ** 2).mean(axis=1)) + 1e-8)
    audible = db > max(-50, np.quantile(db, .85) - 31)
    edges = np.flatnonzero(np.diff(np.r_[False, audible, False]))
    spans = []
    for start, end in zip(edges[::2], edges[1::2]):
        if spans and start - spans[-1][1] < 13:
            spans[-1] = (spans[-1][0], end)
        else:
            spans.append((start, end))
    return [(float(start / 100), float(end / 100)) for start, end in spans if end - start >= 8]


def numbered_boundaries(section, words, spans):
    """Return the upcoming question's first line index and its shared playback boundary."""
    import unicodedata

    candidates = []
    for j, (start, end) in enumerate(spans[:-1]):
        before = start - (spans[j - 1][1] if j else 0)
        following = spans[j + 1][0]
        after = following - end
        if .10 <= end - start <= .70 and before >= .90 and .85 <= after <= 2:
            tokens = {
                to_hira(unicodedata.normalize('NFKC', token).strip().strip('、。.,:()「」'))
                for token, left, right in words if left <= end + .13 and right >= start - .13
            }
            candidates.append((start, following, before, after, tokens))

    lines = section['script']
    for i, (previous, line) in enumerate(zip(lines, lines[1:]), 1):
        part = line.get('part') or ''
        match = PART_NUMBER.fullmatch(part)
        if not match or previous.get('part') == part:
            continue
        number = int(match[1] or match[2])
        labels = {str(number), '一二三四五六七八九'[number - 1], *NUMBER_READINGS[number - 1].split()}
        anchor = line['start']
        onset = NUMBER_ONSETS.get((section['track'], i))
        if onset is None:
            ranked = []
            for start, following, before, after, tokens in candidates:
                if not max(anchor - 14, previous['start'] + .18) < start < min(anchor + 3, line['end'] - .15):
                    continue
                recognized = bool(tokens & labels)
                if part.startswith('(') and (not recognized or before < 1.8):
                    continue
                offset = abs(following - anchor - .15)
                if offset > 1.65 and not recognized and before < 1.95:
                    continue
                score = (4 if recognized else 0) + min(before, 2) * .4
                score -= max(0, offset - .3) * .45 + abs(after - 1.10) * 2
                if abs(start - anchor - .10) < .015:
                    score += 5  # a previous run already moved this boundary to the marker
                ranked.append((score, start))
            if ranked:
                onset = max(ranked)[1]
        if onset is None:
            yield i, None
            continue
        # Leave 100 ms for seeks and for the player's stop/loop check to run before the next syllable.
        cut = round(onset - .10, 2)
        yield i, cut if previous['start'] < cut < line['end'] else None


def star_cue_times(samples):
    """Detect the sustained 440 Hz cue that introduces the Mondai ★ statement."""
    import numpy as np

    size, hop, rate = 640, 160, 16000
    if len(samples) < size:
        return []
    window = np.hanning(size)
    frames = np.lib.stride_tricks.sliding_window_view(samples, size)[::hop]
    tone = window * np.exp(-2j * np.pi * 440 * np.arange(size) / rate)
    energy = (frames ** 2) @ window
    strength = 2 * abs(frames @ tone) ** 2 / np.maximum(energy * window.sum(), 1e-10)
    detected = (strength > .86) & (energy > window.sum() * 10 ** (-43 / 10))
    edges = np.flatnonzero(np.diff(np.r_[False, detected, False]))
    return [float((start * hop + size / 2) / rate) for start, end in zip(edges[::2], edges[1::2])
            if end - start >= 14]


def star_boundaries(section, audio):
    """Assign each verified cue, in order, to its own ★ line."""
    lines = section['script']
    stars = [i for i, line in enumerate(lines) if line.get('sp') == '★']
    if not stars:
        return
    from faster_whisper.audio import decode_audio

    times = star_cue_times(decode_audio(str(audio)))
    if len(times) != len(stars):
        raise ValueError(f"{section['track']}: {len(times)} tones for {len(stars)} ★ statements")
    for i, onset in zip(stars, times):
        cut = round(onset - .10, 2)
        previous_start = lines[i - 1]['start']
        # The last response 「えーっ？」 was originally aligned to speech after the cue.
        if section['track'] == 'CD66' and i == 18:
            previous_start = 76.31
            yield i - 1, previous_start
        if not previous_start < cut < lines[i]['end'] or lines[i - 1].get('part') != lines[i].get('part'):
            raise ValueError(f"{section['track']}: tone at {onset:.2f}s does not match ★ line {i}")
        yield i, cut


def step_align(lesson, out: Path, force: bool, *, numbered=False):
    todo = [s for s in lesson['sections'] if not s.get('noAudio') and (force or not all('start' in l for l in s['script']))]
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
        if numbered:
            audio = out / f"{sec['track']}.mp3"
            spans = speech_spans(audio)
            for i, cut in numbered_boundaries(sec, words[sec['track']], spans):
                if cut is not None:
                    sec['script'][i - 1]['end'] = sec['script'][i]['start'] = cut
            for i, cut in star_boundaries(sec, audio):
                sec['script'][i - 1]['end'] = sec['script'][i]['start'] = cut


R2_PREFIX = 'library/japanese/choukai/'
ENV_FILE = Path(__file__).resolve().parents[4] / 'file-transfer' / 'backend' / '.env'
TYPES = {'.json': 'application/json; charset=utf-8', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png'}


# ---------- words: vocabulary under each script line ----------

POS_VI = {'名詞': 'danh từ', '動詞': 'động từ', '形容詞': 'tính từ い', '形状詞': 'tính từ な', '副詞': 'phó từ',
          '連体詞': 'từ bổ nghĩa', '感動詞': 'thán từ', '接続詞': 'liên từ'}
# Too basic / grammar words: never underlined
STOP = {'する', 'いる', 'ある', 'なる', 'くださる', 'こと', 'もの', 'の', 'ん', 'よう', 'ため', 'ところ', 'はず', 'わけ',
        'そう', 'これ', 'それ', 'あれ', 'どれ', 'ここ', 'そこ', 'あそこ', 'どこ', 'この', 'その', 'あの', 'どの', 'いう', '言う',
        'おる', 'しまう', 'みる', 'いく', 'くる', 'おく', 'あげる', 'もらう', 'くれる', 'さん', 'ちゃん', 'くん', 'ええ', 'はい',
        'いいえ', 'うん', 'ううん', 'もう', 'まだ'}


def tokens(plain: str, tagger):
    """[(start, end, node)] of plain text."""
    out, pos = [], 0
    for w in tagger(plain):
        at = plain.find(w.surface, pos)
        if at < 0:
            continue
        out.append([at, at + len(w.surface), [w]])
        pos = at + len(w.surface)
    return out


def ruby_spans(t: str):
    """Spans of {漢字|かな} groups in the text without furigana marks."""
    spans, shift = [], 0
    for m in FURI.finditer(t):
        start = m.start() - shift
        spans.append((start, start + len(m.group(1)), to_hira(m.group(2))))
        shift += len(m.group(0)) - len(m.group(1))
    return spans


def content(nodes) -> bool:
    f = nodes[-1].feature if len(nodes) == 1 else nodes[0].feature
    if f.pos1 not in POS_VI:
        return False
    if f.pos2 in ('数詞', '固有名詞') or f.pos1 == '感動詞' and f.pos2 == 'フィラー':
        return False
    return True


def lemma_of(nodes) -> tuple:
    """(dictionary form, its reading in hiragana, POS) of a token (or tokens merged by a furigana group)."""
    if len(nodes) == 1:
        f = nodes[0].feature
        base = f.orthBase if f.orthBase and f.orthBase != '*' else nodes[0].surface
        # Words that do not inflect: the reading as written (土曜日 = どようび; the lemma reading would be どようひ)
        kana = f.kanaBase if f.pos1 in ('動詞', '形容詞') else f.kana
        return base, to_hira(kana or f.kana or ''), POS_VI[f.pos1]
    surface = ''.join(n.surface for n in nodes)
    return surface, to_hira(''.join(n.feature.kana or '' for n in nodes)), POS_VI.get(nodes[0].feature.pos1, 'danh từ')


def step_words(lesson):
    lines = [line for sec in lesson['sections'] for line in sec['script']]
    lesson['words'] = mark_words(lines, lesson['id'], [f"{lesson['id']}:"], HERE / 'vocab-todo.json')


def mark_words(lines, lid, scopes, todo_file, *, join_known_nouns=False):
    """Underlines the words of each line ({"t": text with furigana}): line "w" = [[start, end, lemma, said], ...].
    Meanings come from vocab-vi.json (beside this file): the first of "<scope>lemma" for each scope, then "lemma".
    Returns { lemma: { r, pos, vi } }; words with no meaning go to todo_file (tagged with lid), not underlined.
    Also used by tools/dokkai/prepare.py."""
    import fugashi
    tagger = fugashi.Tagger()
    vocab_file = HERE / 'vocab-vi.json'
    vocab = json.loads(vocab_file.read_text('utf-8')) if vocab_file.exists() else {}
    words, todo = {}, {}
    for line in lines:
        plain = FURI.sub(r'\1', line['t'])
        toks = tokens(plain, tagger)
        # A furigana group split into several tokens (郵便|局) becomes one word
        spans = ruby_spans(line['t'])
        for rs, re_, _ in spans:
            i = 0
            while i < len(toks) - 1:
                a, b = toks[i], toks[i + 1]
                if rs <= a[0] < re_ and a[1] < re_ and b[0] < re_:
                    toks[i] = [a[0], b[1], a[2] + b[2]]
                    del toks[i + 1]
                else:
                    i += 1
        # Katakana nouns written together are one word (ボール|ペン, アイス|クリーム)
        KATA = re.compile('^[ァ-ヶー]+$')
        i = 0
        while i < len(toks) - 1:
            a, b = toks[i], toks[i + 1]
            if a[1] == b[0] and all(KATA.match(n.surface) and n.feature.pos1 == '名詞' for n in a[2] + b[2]):
                toks[i] = [a[0], b[1], a[2] + b[2]]
                del toks[i + 1]
            else:
                i += 1
        if join_known_nouns:
            for i in range(len(toks) - 2, -1, -1):
                a, b = toks[i], toks[i + 1]
                compound = plain[a[0]:b[1]]
                if (a[1] == b[0] and vocab.get(compound) not in (None, '', '-')
                        and all(n.feature.pos1 == '名詞' and n.feature.pos2 != '数詞' for n in a[2] + b[2])):
                    toks[i] = [a[0], b[1], a[2] + b[2]]
                    del toks[i + 1]
        marks = []
        for s0, e0, nodes in toks:
            if not content(nodes):
                continue
            lemma, reading, pos = lemma_of(nodes)
            said = to_hira(''.join(n.feature.kana or n.surface for n in nodes))
            # A word that is exactly one furigana group: the book's reading wins (土曜日 = どようび, not どようひ)
            book = next((k for a, b, k in spans if a == s0 and b == e0), None)
            if book:
                said = book
                if lemma == plain[s0:e0]:
                    reading = book
            if lemma in STOP or not lemma.strip():
                continue
            vi = next((vocab[k + lemma] for k in scopes if vocab.get(k + lemma)), None) or vocab.get(lemma)
            if vi == '-':   # names, pieces of greetings: not underlined
                continue
            if not vi:
                todo.setdefault(lemma, {'r': reading, 'pos': pos, 'lesson': lid, 'ex': plain})
                continue
            words[lemma] = {'r': reading, 'pos': pos, 'vi': vi}
            marks.append([s0, e0, lemma, said])
        if marks:
            line['w'] = marks
        else:
            line.pop('w', None)
    if todo_file is None:
        return words
    old = json.loads(todo_file.read_text('utf-8')) if todo_file.exists() else {}
    old = {k: v for k, v in old.items() if v.get('lesson') != lid and k not in vocab}
    old.update(todo)
    todo_file.write_text(json.dumps(old, ensure_ascii=False, indent=1), 'utf-8')
    print(f'words: {len(words)} từ có nghĩa, {len(todo)} từ chưa có nghĩa ({todo_file.name})')
    return words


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


def public_lesson(lesson) -> dict:
    """lesson.json on R2: no answer keys. Recording times are included only with explicit publishTiming.
    Each graded item gets "graded": [true|false per field] so the page knows which fields must be filled in."""
    out = json.loads(json.dumps(lesson))
    for sec in out['sections']:
        for it in sec['items']:
            if 'particleNotes' in it:
                del it['particleNotes']
            if not it.get('example'):
                it['graded'] = [a is not None for a in it.pop('answer', [])]
        for line in sec.get('script', []):
            if not sec.get('publishTiming'):
                line.pop('start', None)
                line.pop('end', None)
    return out


def db_rows(lesson):
    """(section, key items, timing lines or None) for each section: what goes to jp_key / jp_timing."""
    for sec in lesson['sections']:
        items = []
        for it in sec['items']:
            if it.get('example'):
                items.append(None)
                continue
            fields = it.get('fields') or sec['fields']
            item = {'text': [f.get('type') == 'text' for f in fields], 'answer': it['answer']}
            if it.get('particleNotes'):
                item['particleNotes'] = it['particleNotes']
            items.append(item)
        lines = {str(i): [round(l['start'], 3), round(l['end'], 3)] for i, l in enumerate(sec.get('script', []))
                 if isinstance(l.get('start'), (int, float)) and isinstance(l.get('end'), (int, float))}
        yield sec['no'], items, (lines if lines and not sec.get('noAudio') else None)


SQL_HEAD = """-- Made by hub/frontend/tools/choukai/prepare.py --steps db. Answers and line times of every lesson.
-- docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < choukai.sql
-- Same columns Hibernate creates (the service may not have started yet on a new database).
CREATE TABLE IF NOT EXISTS jp_key (
  course varchar(40) NOT NULL, lesson varchar(40) NOT NULL, section integer NOT NULL, items text NOT NULL,
  PRIMARY KEY (course, lesson, section));
CREATE TABLE IF NOT EXISTS jp_timing (
  course varchar(40) NOT NULL, lesson varchar(40) NOT NULL, section integer NOT NULL, lines text NOT NULL,
  updated_by uuid NOT NULL, updated_at timestamp(6) with time zone NOT NULL,
  PRIMARY KEY (course, lesson, section));
BEGIN;
"""


def step_db(force: bool, data: Path = DATA, course: str = 'choukai'):
    """Writes japanese/data/<course>.sql for every lesson in data/<course> (also used by tools/dokkai/prepare.py)."""
    q = lambda v: '$j$' + v + '$j$'   # dollar quoting: JSON never contains $j$
    on_timing = ('DO UPDATE SET lines = EXCLUDED.lines, updated_by = EXCLUDED.updated_by, updated_at = now()'
                 if force else 'DO NOTHING')
    sql = [SQL_HEAD]
    keys = times = 0
    for d in sorted(data.iterdir()):
        f = d / 'lesson.json'
        if not f.exists():
            continue
        lesson = json.loads(f.read_text('utf-8'))
        for no, items, lines in db_rows(lesson):
            sql.append(f"INSERT INTO jp_key (course, lesson, section, items) VALUES ('{course}', {q(lesson['id'])}, {no}, "
                       f"{q(json.dumps(items, ensure_ascii=False))}) "
                       "ON CONFLICT (course, lesson, section) DO UPDATE SET items = EXCLUDED.items;\n")
            keys += 1
            if lines:
                sql.append(f"INSERT INTO jp_timing (course, lesson, section, lines, updated_by, updated_at) VALUES ('{course}', {q(lesson['id'])}, {no}, "
                           f"{q(json.dumps(lines))}, '00000000-0000-0000-0000-000000000000', now()) "
                           f"ON CONFLICT (course, lesson, section) {on_timing};\n")
                times += 1
    sql.append('COMMIT;\n')
    out = data.parent / f'{course}.sql'
    out.write_text(''.join(sql).replace('choukai.sql', out.name), 'utf-8')
    print(f'db: {out} ({keys} mục có đáp án, {times} mục có thời điểm câu'
          f'{", ghi đè thời điểm" if force else ", giữ thời điểm đã có trong database"})')
    print(f'   chạy trên VPS: docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < {out.name}')


def step_upload(force: bool, data: Path = DATA, prefix: str = R2_PREFIX, *, include=None):
    """Đẩy cả thư mục data/<khóa> (mọi bài + index.json) lên R2: <bucket>/library/japanese/<khóa>/. Bỏ qua file không đổi."""
    import hashlib
    import boto3
    from botocore.exceptions import ClientError
    cfg = r2_settings()
    s3 = boto3.client('s3', endpoint_url=f"https://{cfg['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
                      aws_access_key_id=cfg['R2_ACCESS_KEY_ID'], aws_secret_access_key=cfg['R2_SECRET_ACCESS_KEY'],
                      region_name='auto')
    sent = kept = 0
    for f in sorted(data.rglob('*')):
        if not f.is_file() or f.name.endswith('.words.json') or f.name.startswith('.'):
            continue  # .words.json: kết quả Whisper để align lại, trang web không dùng
        relative = f.relative_to(data).as_posix()
        if include is not None and not include(relative):
            continue
        key = prefix + relative
        if f.name == 'lesson.json':   # answers and line times stay in the database
            body = json.dumps(public_lesson(json.loads(f.read_text('utf-8'))), ensure_ascii=False).encode('utf-8')
        else:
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
    p.add_argument('--steps', default='audio,images,align', help='audio,images,align,words,upload,db')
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
        step_align(lesson, out, ARGS.force, numbered=True)
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
    if 'words' in steps:
        step_words(lesson)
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
    if 'upload' in steps or 'db' in steps:
        step_db(ARGS.force and 'db' in steps)   # --force with upload alone re-sends files, it does not overwrite admin times
    print('xong')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
