"""Blank-cell landmarks from the printed workbook at a 600 × 905 reference size."""
import json
from pathlib import Path


def grid(columns, edges, blanks, first_row=1):
    return [[{
        'x': round((columns[col] + 4) / 600, 5),
        'width': round((columns[col + 1] - columns[col] - 8) / 600, 5),
        'y': round((edges[row] + (edges[row + 1] - edges[row]) * .76) / 905, 5),
    } for col in empty] for row, empty in enumerate(blanks, first_row)]


top = [94, 119, 144, 168, 193, 218, 243, 268, 293]
page31 = [94, 119, 144, 169, 194, 219, 244, 269]
page48 = [94, 118, 143, 168, 193, 218, 243]
TABLE_SLOTS = {
    3: grid([79, 149, 220, 290], top, [(0,2),(1,2),(0,2),(0,1),(1,2),(0,2),(1,2)])
       + grid([327, 397, 467, 538], top, [(1,2),(0,2),(0,1),(1,2),(0,2),(0,1),(1,2),(0,2)], 0),
    11: grid([81, 187, 293], page31, [(1,),(0,),(1,),(1,),(0,),(1,)])
        + grid([328, 435, 540], page31, [(1,),(0,),(1,),(1,),(0,),(1,),(1,)], 0),
    15: grid([79, 220, 360, 501], [94,119,144,169,194,219,243,269,293,318,343,368],
             [(0,1),(0,2),(1,2),(1,2),(0,2),(0,1),(1,2),(0,2),(1,2),(0,1)]),
    17: grid([79, 162, 263, 355, 446, 538], [114,139,164,189,213,238,263,288,313,338],
             [(1,2,4),(2,3),(1,3,4),(1,2),(1,2,3),(1,3,4),(2,4),(3,4)]),
    27: grid([82, 233, 385, 535], [94,118,143,168,193,218,242,267,292,317],
             [(1,2),(0,2),(0,1),(1,2),(0,2),(0,1),(1,2),(0,2)]),
    39: [[{'x': round(x/600, 5), 'width': round((end-x)/600, 5), 'y': round(y/905, 5)}]
         for cols, end in [([135,148,136,153,150], 290), ([395,429,420,410,453], 535)]
         for x, y in zip(cols, [711,736,761,786,811])],
    53: grid([76, 182, 287], page48, [(1,),(0,),(1,),(1,),(0,)])
        + grid([324, 430, 535], page48, [(1,),(0,),(1,),(1,),(0,),(1,)], 0),
}


def add_table_slots(lesson):
    for section in lesson['sections']:
        for block in section['blocks']:
            if not block.get('table'):
                continue
            slots = TABLE_SLOTS[block['page']]
            for item, row in zip(block['items'], slots, strict=True):
                if item['fields'] != len(row):
                    raise ValueError(f"Unexpected field count on page {block['page']}, row {item['label']}")
                item['slots'] = row
    return lesson


if __name__ == '__main__':
    data = Path(__file__).resolve().parents[2] / 'japanese/data/bunkei'
    for path in sorted(data.glob('*/lesson.json')):
        lesson = json.loads(path.read_text('utf-8'))
        if any(block.get('table') for sec in lesson['sections'] for block in sec['blocks']):
            path.write_text(json.dumps(add_table_slots(lesson), ensure_ascii=False, indent=1), encoding='utf-8')
            print(f'Added table coordinates: {lesson["id"]}')
