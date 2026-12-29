"""Chuẩn bị bài tập nghe của giáo trình chính (Minna no Nihongo II Honsatsu, phần 問題 cuối mỗi bài) cho /japanese/,
Giáo trình → Bài tập (course "mondai", hash #hon-26-m1). Giao diện nghe dùng chung ListeningLesson với Nghe hiểu.

lesson.json (câu hỏi, script có furigana, đáp án) chép tay từ "問題のスクリプト、解答例" cuối sách (trang PDF 296–324).
Định dạng giống tools/choukai (xem skill choukai-lesson); khác: track = "CD02"... (số trên loa trong sách), file nghe
"Nghe Honsatsu/minna_shokyu_2_002.mp3"; câu hỏi mở (問題 1) có "sample" = câu trả lời mẫu của sách.
Các bước, chạy lại được:
  1. audio  : Nghe Honsatsu/minna_shokyu_2_NNN.mp3 -> japanese/data/mondai/<bài>/CDNN.mp3 (mono 96k)
  2. images : cắt hình theo crops.json {bài: {tên: [trang PDF đếm từ 0, x0, y0, x1, y1]}} (px, trang rộng 1500 px)
  3. align  : Whisper nghe từng track, ghi thời điểm từng câu script (như tools/choukai)
  4. words  : tách từ script + nghĩa tiếng Việt (dùng chung tools/choukai/vocab-vi.json; "mon26:từ" = nghĩa riêng)
  5. upload : đẩy data/mondai lên R2 (library/japanese/mondai/), lesson.json không có đáp án / thời điểm. Cũng ghi SQL.
  6. db     : ghi japanese/data/mondai.sql (đáp án -> jp_key, thời điểm -> jp_timing). Chạy trên VPS:
                docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < mondai.sql

  python -I tools/mondai/prepare.py 26 --book "C:/.../N4"        (audio, images, align)
  python -I tools/mondai/prepare.py 26 --steps words
  python -I tools/mondai/prepare.py 26 --steps upload
"""
import argparse
import glob
import importlib.util
import json
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / 'japanese' / 'data' / 'mondai'
AUDIO_DIR = 'Nghe Honsatsu'
R2_PREFIX = 'library/japanese/mondai/'

sys.dont_write_bytecode = True
_spec = importlib.util.spec_from_file_location('choukai_prepare', HERE.parent / 'choukai' / 'prepare.py')
ck = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ck)


def book_pdf(book: Path) -> Path:
    # Tên file có dấu tiếng Việt: tìm theo "Honsatsu" (OneDrive có thể lưu tên ở dạng Unicode khác)
    hits = [p for p in glob.glob(str(book / '*.pdf')) if 'Honsatsu' in p]
    if not hits:
        raise SystemExit(f'Không thấy PDF Honsatsu trong {book}')
    return Path(hits[0])


def step_audio(lesson, out: Path, book: Path, force: bool):
    for s in lesson['sections']:
        dst = out / f"{s['track']}.mp3"
        if dst.exists() and not force:
            continue
        num = int(s['track'].removeprefix('CD'))
        src = book / AUDIO_DIR / f'minna_shokyu_2_{num:03d}.mp3'
        if not src.exists():
            print('  ! không có file nghe', src.name)
            continue
        print('audio', src.name, '->', dst.name)
        subprocess.run([ck.ffmpeg(), '-y', '-loglevel', 'error', '-i', str(src), '-ac', '1', '-b:a', '96k', str(dst)], check=True)


def step_images(lesson_id, out: Path, book: Path, force: bool):
    crops = json.loads((HERE / 'crops.json').read_text('utf-8')).get(lesson_id, {}) if (HERE / 'crops.json').exists() else {}
    if not crops:
        return
    import pymupdf
    doc = pymupdf.open(book_pdf(book))
    for name, (page, x0, y0, x1, y1) in crops.items():
        dst = out / name
        if dst.exists() and not force:
            continue
        p = doc[page]
        k = p.rect.width / 1500
        print('image', name)
        p.get_pixmap(dpi=200, clip=pymupdf.Rect(x0 * k, y0 * k, x1 * k, y1 * k)).save(dst, jpg_quality=82)


def step_words(lesson):
    lines = [line for sec in lesson['sections'] for line in sec['script']]
    lesson['words'] = ck.mark_words(lines, lesson['id'], [f"mon{lesson['id']}:", f"{lesson['id']}:"], HERE / 'vocab-todo.json')


def main():
    p = argparse.ArgumentParser()
    p.add_argument('lesson')
    p.add_argument('--book', help='thư mục có PDF Honsatsu và thư mục "Nghe Honsatsu" (cần cho audio, images)')
    p.add_argument('--steps', default='audio,images,align', help='audio,images,align,words,upload,db')
    p.add_argument('--model', default='small', help='model Whisper: small / medium / large-v3')
    p.add_argument('--force', action='store_true')
    args = p.parse_args()
    ck.ARGS = args   # ck.step_align đọc ARGS.model
    out = DATA / args.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    steps = args.steps.split(',')
    if ('audio' in steps or 'images' in steps) and not args.book:
        raise SystemExit('Bước audio/images cần --book')
    book = Path(args.book) if args.book else None
    if 'audio' in steps:
        step_audio(lesson, out, book, args.force)
    if 'images' in steps:
        step_images(args.lesson, out, book, args.force)
    if 'align' in steps:
        ck.step_align(lesson, out, args.force, numbered=True)
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
    if 'words' in steps:
        step_words(lesson)
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
    idx = []
    for d in sorted(DATA.iterdir()):
        f = d / 'lesson.json'
        if f.exists():
            l = json.loads(f.read_text('utf-8'))
            idx.append({'id': l['id'], 'title': l['title'], 'sections': len(l['sections'])})
    (DATA / 'index.json').write_text(json.dumps(idx, ensure_ascii=False, indent=1), 'utf-8')
    if 'upload' in steps:
        ck.step_upload(args.force, DATA, R2_PREFIX)
    if 'upload' in steps or 'db' in steps:
        ck.step_db(args.force and 'db' in steps, DATA, 'mondai')
    print('xong')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
