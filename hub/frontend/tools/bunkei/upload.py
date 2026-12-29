"""Upload the generated workbook to the private R2 library."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import sys

import boto3
from botocore.exceptions import ClientError

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS / 'choukai'))
from prepare import r2_settings

DATA = TOOLS.parent / 'japanese' / 'data' / 'bunkei'
PREFIX = 'library/japanese/bunkei/'
CONTENT_TYPES = {'.json': 'application/json; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png'}


def manifest():
    index = DATA / 'index.json'
    for entry in json.loads(index.read_text('utf-8')):
        lesson_dir = DATA / entry['id']
        lesson_file = lesson_dir / 'lesson.json'
        lesson = json.loads(lesson_file.read_text('utf-8'))
        for page in lesson['pages']:
            yield lesson_dir / f'p{page}.jpg'
        for section in lesson['sections']:
            for block in section['blocks']:
                if 'illustration' in block:
                    yield lesson_dir / block['illustration']['file']
        yield lesson_file
    yield index


def main():
    paths = list(dict.fromkeys(manifest()))
    for path in paths:
        if not path.is_file():
            raise SystemExit(f'Missing workbook asset: {path}')
    cfg = r2_settings()
    bucket = cfg['R2_BUCKET']
    client = boto3.client(
        's3', endpoint_url=f"https://{cfg['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com",
        aws_access_key_id=cfg['R2_ACCESS_KEY_ID'], aws_secret_access_key=cfg['R2_SECRET_ACCESS_KEY'],
        region_name='auto',
    )

    def upload(path):
        key = PREFIX + path.relative_to(DATA).as_posix()
        content = path.read_bytes()
        digest = hashlib.md5(content).hexdigest()
        try:
            previous = client.head_object(Bucket=bucket, Key=key)
        except ClientError as exc:
            if exc.response['ResponseMetadata']['HTTPStatusCode'] != 404:
                raise
            previous = {}
        if previous.get('ETag', '').strip('"') == digest:
            return False
        result = client.put_object(
            Bucket=bucket, Key=key, Body=content, ContentType=CONTENT_TYPES[path.suffix],
            CacheControl='private, max-age=300',
        )
        if result['ETag'].strip('"') != digest:
            raise RuntimeError(f'R2 checksum mismatch: {key}')
        return True

    # Publish the assets first, then the lesson manifests and finally the index.
    with ThreadPoolExecutor(max_workers=8) as pool:
        uploaded = sum(pool.map(upload, (path for path in paths if path.suffix != '.json')))
        uploaded += sum(pool.map(upload, (path for path in paths if path.name == 'lesson.json')))
    uploaded += upload(paths[-1])
    print(f'R2 {PREFIX}: {uploaded} uploaded, {len(paths) - uploaded} unchanged')


if __name__ == '__main__':
    main()
