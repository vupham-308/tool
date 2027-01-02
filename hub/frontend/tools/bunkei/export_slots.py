"""Locate printed answer spaces in private workbook scans without changing the page images."""
import json
from pathlib import Path
import re

import numpy as np
from PIL import Image
from scipy import ndimage

from table_slots import add_table_slots

HERE = Path(__file__).resolve().parent
DATA = HERE.parents[1] / 'japanese/data'
FIELDS = re.compile(r'〔[^〕]+〕|（　）')
PASSAGE_SLOTS = {
    6: [(155,224,760),(360,429,760),(145,211,785),(155,224,810),(357,429,810)],
    46: [(386,434,531),(487,531,556),(244,291,606),(487,535,606),
         (345,391,655),(161,203,680),(161,203,705),(375,421,705)],
    58: [(326,454,662),(250,380,686),(289,417,712),(253,379,737),(326,453,787),(215,345,812)],
}
# Printed blanks whose faint rule or closing parenthesis was missed by detection.
VERIFIED_SLOTS = {
    (4,4,'3'): [(176,198,139)],
    (4,6,'1'): [(114,529,480)],
    (4,6,'2'): [(114,529,530)],
    (4,6,'3'): [(114,529,580)],
    (4,6,'4'): [(114,529,630)],
    (4,6,'5'): [(114,529,681)],
    (9,1,'3'): [(135,156,183),(246,267,183)],
    (10,3,'1'): [(101,537,112)],
    (13,3,'1'): [(175,265,568)],
    (13,3,'3'): [(233,329,668)],
    (15,3,'1'): [(247,341,655)],
    (15,3,'2'): [(253,345,681)],
    (21,2,'1'): [(98,537,382)],
    (28,5,'4'): [(302,358,639)],
    (29,1,'2'): [(147,168,158),(224,243,158)],
    (29,1,'5'): [(183,205,233),(270,292,233)],
    (31,1,'2'): [(121,144,158),(246,267,158)],
    (32,4,'3'): [(254,347,163)],
    (32,4,'5'): [(216,311,213)],
    (32,5,'1'): [(110,536,506)],
    (32,5,'2'): [(110,536,557)],
    (32,5,'3'): [(110,536,607)],
    (32,5,'4'): [(110,536,657)],
    (33,1,'1'): [(99,536,229)],
    (33,1,'2'): [(99,536,279)],
    (33,1,'3'): [(99,536,330)],
    (33,1,'4'): [(99,536,380)],
    (33,1,'5'): [(99,536,431)],
    (33,1,'6'): [(99,536,481)],
    (37,3,'1'): [(137,537,585)],
    (38,4,'3'): [(251,346,187)],
    (40,3,'9'): [(239,309,402)],
    (43,2,'1'): [(165,257,569)],
    (43,2,'4'): [(151,242,643)],
    (43,2,'5'): [(150,241,669)],
    (43,2,'9'): [(320,405,770)],
    (48,3,'4'): [(105,537,291)],
    (48,4,'2'): [(254,289,660)],
    (48,4,'4'): [(244,275,710)],
    (57,1,'2'): [(288,310,158),(399,420,158)],
    (61,4,'8'): [(421,515,340),(160,253,366)],
    (64,4,'6'): [(335,419,774)],
}


def slot(x, end, y, width, height):
    return dict(x=round(x/width,5), width=round((end-x)/width,5), y=round(y/height,5))


def parentheses(image):
    labels, _ = ndimage.label(image < 232, structure=np.ones((3,3)))
    brackets = []
    for label, region in enumerate(ndimage.find_objects(labels), 1):
        y, x = region
        w, h = x.stop-x.start, y.stop-y.start
        if not (3 <= w <= 13 and 14 <= h <= 29 and h >= 1.55*w):
            continue
        rows, cols = np.where(labels[region] == label)
        means = [cols[(rows >= lo*h) & (rows < hi*h)].mean() for lo,hi in ((0,.24),(.33,.67),(.76,1))]
        top, middle, bottom = means
        if min(top-middle,bottom-middle) >= .85:
            brackets.append((y.start,y.stop,x.start,x.stop,True))
        elif min(middle-top,middle-bottom) >= .85:
            brackets.append((y.start,y.stop,x.start,x.stop,False))
    brackets.sort(key=lambda b: b[2])
    result = []
    for top,bottom,x,end,opening in brackets:
        if opening or x < 115:
            continue
        # A blank may share parentheses with a printed verb and ellipsis.
        # Find the end of the printed text to the left of the closing parenthesis.
        left_limit = max(55,x-330)
        right = x-3
        strip = image[top+2:bottom-1,left_limit:right]
        ink = np.flatnonzero((strip < 178).any(axis=0))
        if not len(ink):
            continue
        left = left_limit + int(ink[-1]) + 4
        if right-left < 22:
            continue
        result.append((left,right,bottom+3))
    return result


def underline_slots(image):
    result = []
    for y in range(150, image.shape[0]-100):
        mask = image[y,:] < 206
        for x,z in np.diff(np.r_[False,mask,False]).nonzero()[0].reshape(-1,2):
            if z-x < 75 or x < 60 or z > image.shape[1]-25:
                continue
            if (image[y-23:y-4,x+4:z-4]<160).mean() > .009:
                continue
            if any(abs(y-y0)<5 and x<z0 and x0<z for x0,z0,y0 in result[-20:]):
                continue
            result.append((x+3,z-3,y))
    return result


def annotate(lesson):
    add_table_slots(lesson)
    landmarks = (HERE/'layout.txt').read_text('utf-8-sig').splitlines()
    page_blocks = {}
    for section in lesson['sections']:
        for block in section['blocks']:
            page_blocks.setdefault(block['page'], []).append((section['no'], block))
    for page, blocks in page_blocks.items():
        image = np.asarray(Image.open(DATA/'.bunkei'/f'{page}.jpg').convert('L'))
        h,w = image.shape
        candidates = parentheses(image) + underline_slots(image)
        groups = landmarks[page-1].split()[1:]
        for (section, block), group in zip(blocks,groups,strict=True):
            if block.get('table'):
                continue
            if block.get('passage'):
                for item, (x,end,y) in zip(block['items'],PASSAGE_SLOTS[page],strict=True):
                    item['slots'] = [slot(x,end,y,600,905)]
                continue
            anchors = [int(y) for y in group.split(':')[1].split('*')[0].split(',')]
            for item, anchor in zip(block['items'],anchors,strict=True):
                verified = VERIFIED_SLOTS.get((page, section, item['label']))
                if verified:
                    if len(verified) != item['fields']:
                        raise ValueError(f"Unexpected field count at page {page}, row {item['label']}")
                    item['slots'] = [slot(x,end,y,600,905) for x,end,y in verified]
                    continue
                if item.get('slots'):
                    continue
                fields = FIELDS.findall(item['text'])
                blanks = [i for i,f in enumerate(fields) if f == '（　）']
                if not fields and not item.get('options'):
                    blanks = [0]
                if not blanks:
                    continue
                top = (anchor - 5) * 4
                bottom = item['cut'] * 4
                near = [(x,end,y) for x,end,y in candidates if top <= y < bottom and x >= 95]
                near.sort(key=lambda v: v[2])
                lines = []
                for candidate in near:
                    if not lines or candidate[2] - lines[-1][0][2] > 7:
                        lines.append([])
                    lines[-1].append(candidate)
                near = [v for line in lines for v in sorted(line)]
                if len(near) != len(blanks):
                    continue
                coords = [None]*item['fields']
                for i,(x,end,y) in zip(blanks,near):
                    coords[i] = slot(x,end,y,w,h)
                item['slots'] = coords
    return lesson


if __name__ == '__main__':
    for p in sorted((DATA/'bunkei').glob('*/lesson.json')):
        lesson = json.loads(p.read_text('utf-8'))
        p.write_text(json.dumps(annotate(lesson),ensure_ascii=False,indent=1),encoding='utf-8')
