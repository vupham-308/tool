"""Chuẩn bị dữ liệu một bài Đọc hiểu (Minna no Nihongo II, 初級で読めるトピック25, sách "Đọc hiểu.pdf") cho /japanese/.

lesson.json (bài đọc có furigana, câu hỏi, đáp án) chép tay từ bản scan. Các bước, chạy lại được:
  1. images : cắt hình (tranh, bảng, biểu đồ) từ PDF -> JPG theo CROPS bên dưới
  2. words  : tách từ bài đọc + câu hỏi, ghép nghĩa tiếng Việt (dùng chung tools/choukai/vocab-vi.json; "dk26:từ" = nghĩa
              riêng cho bài đọc 26), ghi "w" vào từng đoạn / câu hỏi và "words" vào lesson.json. Từ chưa có nghĩa:
              tools/dokkai/vocab-todo.json
  3. upload : đẩy data/dokkai lên R2 (library/japanese/dokkai/); lesson.json đưa lên KHÔNG có đáp án (trừ câu ví dụ).
              Cũng ghi dokkai.sql như bước db.
  4. db     : ghi japanese/data/dokkai.sql: đáp án -> jp_key (course "dokkai"). Chạy trên VPS:
                docker exec -i postgres psql -U japanese -d japanese -v ON_ERROR_STOP=1 < dokkai.sql

  python -I tools/dokkai/prepare.py 26 --book "C:/.../N4"            (images, words)
  python -I tools/dokkai/prepare.py 26 --steps words
  python -I tools/dokkai/prepare.py 26 --steps upload
Cần: pip install pymupdf pillow fugashi unidic-lite boto3
"""
import argparse
import importlib.util
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / 'japanese' / 'data' / 'dokkai'
PDF_NAME = 'Đọc hiểu.pdf'
R2_PREFIX = 'library/japanese/dokkai/'

# Phần dùng chung với Nghe hiểu: tách từ, ghi SQL, đẩy R2
sys.dont_write_bytecode = True   # không để lại __pycache__ trong tools/choukai
_spec = importlib.util.spec_from_file_location('choukai_prepare', HERE.parent / 'choukai' / 'prepare.py')
ck = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(ck)

# Vùng cắt hình: crops.json {bài: {tên file: [trang PDF đếm từ 0, x0, y0, x1, y1]}}, tọa độ px trên trang render rộng
# RENDER_W (cao ~2119). Ảnh ra rộng tối đa MAX_W px.
RENDER_W = 1500
MAX_W = 900
CROPS = json.loads((HERE / 'crops.json').read_text('utf-8'))


def step_images(lesson_id, out: Path, book: Path, force: bool):
    import pymupdf
    from PIL import Image
    crops = CROPS.get(lesson_id, {})
    if not crops:
        print('images: bài này chưa có vùng cắt (CROPS)')
        return
    doc = pymupdf.open(book / PDF_NAME)
    for name, (page, x0, y0, x1, y1) in crops.items():
        dest = out / name
        if dest.exists() and not force:
            continue
        pg = doc[page]
        k = pg.rect.width / RENDER_W
        clip = pymupdf.Rect(x0 * k, y0 * k, x1 * k, y1 * k)
        z = min(1.0, MAX_W / clip.width) * 1.0
        pix = pg.get_pixmap(matrix=pymupdf.Matrix(z, z), clip=clip)
        im = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
        im.save(dest, quality=85, optimize=True)
        print('images:', name, im.size)


def step_words(lesson):
    """Bài đọc (mỗi đoạn "t") và câu hỏi (prompt của item) được gạch chân từ."""
    lines = [b for r in lesson['readings'] for b in r['passage'] if b.get('t')]
    items = [it for sec in lesson['sections'] for it in sec['items'] if it.get('prompt')]
    proxies = [{'t': it['prompt']} for it in items]
    lesson['words'] = ck.mark_words(lines + proxies, lesson['id'], [f"dk{lesson['id']}:"], HERE / 'vocab-todo.json')
    for it, p in zip(items, proxies):
        if p.get('w'):
            it['w'] = p['w']
        else:
            it.pop('w', None)


def main():
    p = argparse.ArgumentParser()
    p.add_argument('lesson')
    p.add_argument('--book', help='thư mục có Đọc hiểu.pdf (cần cho bước images)')
    p.add_argument('--steps', default='images,words', help='images,words,upload,db')
    p.add_argument('--force', action='store_true')
    args = p.parse_args()
    out = DATA / args.lesson
    path = out / 'lesson.json'
    lesson = json.loads(path.read_text('utf-8'))
    steps = args.steps.split(',')
    if 'images' in steps:
        if not args.book:
            raise SystemExit('Bước images cần --book')
        step_images(args.lesson, out, Path(args.book), args.force)
    if 'words' in steps:
        step_words(lesson)
        path.write_text(json.dumps(lesson, ensure_ascii=False, indent=1), 'utf-8')
    # Danh sách bài cho trang web
    idx = []
    for d in sorted(DATA.iterdir()):
        f = d / 'lesson.json'
        if f.exists():
            l = json.loads(f.read_text('utf-8'))
            idx.append({'id': l['id'], 'title': l['title'], 'readings': [r['title'] for r in l['readings']]})
    (DATA / 'index.json').write_text(json.dumps(idx, ensure_ascii=False, indent=1), 'utf-8')
    if 'upload' in steps:
        ck.step_upload(args.force, DATA, R2_PREFIX)
    if 'upload' in steps or 'db' in steps:
        ck.step_db(False, DATA, 'dokkai')
    print('xong')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
