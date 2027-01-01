"""Build reusable practice data from the local textbook vocabulary and authored examples."""
import json
import re
import sys
from pathlib import Path

import fugashi

FRONTEND = Path(__file__).resolve().parents[2]
TAGGER = fugashi.Tagger()
KANJI = re.compile(r'[一-龯々]')
KNOWN = {'東照宮':'とうしょうぐう','左甚五郎':'ひだりじんごろう','出雲大社':'いずもたいしゃ',
         '親子どんぶり':'おやこどんぶり','4分の1':'よんぶんのいち','5年生':'ごねんせい',
         '長崎':'ながさき','仙台':'せんだい','日光':'にっこう','志賀高原':'しがこうげん',
         '星出':'ほしで','彰彦':'あきひこ','新神戸':'しんこうべ',
         '浦島':'うらしま','太郎':'たろう','お姫様':'おひめさま',
         '安藤':'あんどう','百福':'ももふく'}
NUMBER = dict(zip('0123456789',['ぜろ','いち','に','さん','よん','ご','ろく','なな','はち','きゅう']))

def hira(text):
    return ''.join(chr(ord(c)-96) if 'ァ'<=c<='ヶ' else c for c in text)

def annotate(text):
    out=[]
    for token in TAGGER(text):
        surface=token.surface
        if not KANJI.search(surface):
            out.append(surface)
            continue
        reading=KNOWN.get(surface) or hira(token.feature.kana or surface)
        if KANJI.search(reading):
            out.append(surface)
            continue
        tail=''
        while surface and reading and surface[-1]==reading[-1] and not KANJI.match(surface[-1]):
            tail=surface[-1]+tail
            surface=surface[:-1]
            reading=reading[:-1]
        # Ruby only covers kanji. Keep attached kana and numerals in the base text.
        lead=''
        while surface and not KANJI.match(surface[0]):
            c=surface[0]
            r=NUMBER.get(c,hira(c))
            if not reading.startswith(r):break
            lead+=c
            surface=surface[1:]
            reading=reading[len(r):]
        chunks=re.split(r'([一-龯々]+)',surface)
        pattern=''.join('(.+?)' if i%2 else re.escape(hira(chunk)) for i,chunk in enumerate(chunks))
        match=re.fullmatch(pattern,reading)
        if match:
            out.append(lead+''.join(chunk+'{'+match[i//2+1]+'}' if i%2 else chunk
                                   for i,chunk in enumerate(chunks))+tail)
        else:
            out.append(KNOWN.get(token.surface) and token.surface+'{'+KNOWN[token.surface]+'}' or token.surface)
    return ''.join(out)

def clean_head(entry, target):
    reading=entry['reading'].strip().rstrip('。')
    head=entry['kanji'].split('\n')[0].strip().rstrip('。')
    head=re.sub(r'［(お|ご|さん|失礼します|－|な)］',r'\1',head)
    if not head or any(c in head for c in '［（') or head=='－':
        head=reading
    head=head.replace('－','～')
    if not head or head=='～':head=target
    if not reading:reading=target
    return head,reading

def example(marked,translation):
    match=re.search(r'\[([^\[\]]+)\]',marked)
    before,target,after=marked[:match.start()],match[1],marked[match.end():]
    # Keep the vocabulary, any following ending, and sentence-ending punctuation together.
    parts=[part for part in re.split(r'(?<=[、。！？])',before) if part]+[target+after]
    if len(parts)==1 and after and after not in '。！？':
        parts=[target,after]
    if len(parts)==1:
        parts=['この表現は、','「'+target+after.rstrip('。')+'」です。']
        translation='Cách nói này là “'+translation.rstrip('.')+'”.'
    return [ ''.join(annotate(part) for part in parts),translation,target,parts ]

def variants(marked,translation):
    yield marked,translation
    base=marked.rstrip('。')
    # Use a direct yes/no question where the base is a polite statement.
    polite=base.rstrip(']')
    if re.search(r'(です|ます|ました|ません)$',polite):
        yield base+'か。', 'Có đúng là '+translation[0].lower()+translation[1:].rstrip('.')+' không?'
        spoken_recall=False
    else:
        spoken_recall=True
    quote=base.replace('「','『').replace('」','』')
    # Reuse the target in short speaking, listening and reading contexts.
    for prefix, suffix, lead in [
        ('先生は「','」と言いました。','Giáo viên nói “'),
        ('ノートに「','」と書きました。','Tôi ghi vào vở “'),
        ('「','」という文を読みました。','Tôi đã đọc câu “'),
    ]:
        yield prefix+quote+suffix,lead+translation.rstrip('.')+'”.'
    if spoken_recall:
        yield '友達に「'+quote+'」と言いました。','Tôi nói với bạn “'+translation.rstrip('.')+'”.'

def authored_example(marked, translation, reading=''):
    prefix, tail = marked.split('[', 1)
    target, suffix = tail.split(']', 1)
    assert target and '[' not in suffix and ']' not in suffix
    parts = [part for part in re.split(r'(?<=[、。！？])', prefix) if part]
    parts.extend(part for part in re.split(r'(?<=[、。！？])', target + suffix) if part)
    if len(parts)==1:
        sentence=parts[0]
        offset=0
        for token in TAGGER(sentence):
            offset+=len(token.surface)
            if offset>=len(target) and token.feature.pos1=='助詞' and token.surface not in ('の','と'):
                tail=sentence[offset:]
                if re.search(r'[ぁ-ヿ一-龯々]',tail):
                    parts=[sentence[:offset],tail]
                    break
    ruby=''.join(annotate(part) for part in parts)
    if re.fullmatch(r'(田中|山田|鈴木|佐藤|高橋)様',target):
        ruby=ruby.replace('様{よう}','様{さま}')
    if target=='方' and reading=='かた':
        ruby=ruby.replace('方{ほう}','方{かた}')
    ruby=ruby.replace('四{よん}日{か}','四{よっ}日{か}')
    ruby=ruby.replace('非常{ひじょう}袋{ふくろ}','非常{ひじょう}袋{ぶくろ}')
    ruby=ruby.replace('日本{にっぽん}語{ご}','日本{にほん}語{ご}')
    ruby=ruby.replace('姫{ひめ}様{よう}','姫{ひめ}様{さま}')
    ruby=re.sub(r'(曜\{[^{}]+\})日\{ひ\}',r'\1日{び}',ruby)
    return [ruby, translation, target, parts]

LESSON_MEANINGS = {
    28: {9:'đáng khen, giỏi', 16:'được yêu thích, được ưa chuộng', 51:'nhà thi đấu, nhà tập thể thao'},
    29: {13:'nhầm, làm sai', 18:'dọn dẹp', 22:'kính, thủy tinh', 32:'chuyến tàu điện vừa chạy',
         41:'ôi, may quá (thể hiện sự an tâm)', 48:'đổ, ngã'},
    30: {6:'đưa về chỗ cũ, trả lại', 30:'ao, hồ', 37:'túi đựng vật dụng khẩn cấp',
         40:'đèn pin', 41:'như là…, chẳng hạn như…', 43:'một… nọ', 46:'khó chịu, không thích'},
    31: {2:'tìm thấy, tìm ra', 3:'xin nghỉ', 4:'dự thi', 7:'những ngày nghỉ liên tiếp',
         15:'chi nhánh', 20:'lúc về, trên đường về', 27:'Nozomi (tên dịch vụ tàu Shinkansen)',
         35:'khó chịu, không thích'},
    32: {5:'tạnh (mưa, tuyết)', 11:'đông, ùn (đường)', 16:'kỳ lạ, buồn cười',
         34:'đội, nhóm', 50:'gặp khó khăn, thấy phiền', 51:'vé số', 52:'trúng (vé số, giải thưởng)'},
    41: {1:'nhận (khiêm nhường ngữ của もらいます)', 6:'đối xử tử tế',
         9:'sự chúc mừng, quà mừng', 16:'con khỉ', 26:'hệ thống sưởi, chế độ sưởi',
         27:'điều hòa, chế độ làm mát', 35:'cô, dì, bác gái (của mình)',
         36:'cô, dì, bác gái (của người khác)', 38:'hậu tố lịch sự sau tên nghề nghiệp hoặc vai trò',
         45:'truyện cổ tích, truyện dân gian', 47:'người đàn ông'},
    42: {7:'căn hộ, nhà trọ', 9:'nhạc sĩ, người hoạt động trong lĩnh vực âm nhạc',
         28:'phong bì đựng tiền mừng', 29:'khăn gói đồ vuông kiểu Nhật', 41:'có, được phát (tiền thưởng)',
         44:'mì ly ăn liền', 49:'phổ biến, nhân rộng', 50:'khảo sát thị trường',
         51:'bẻ, đập vỡ, chia ra', 52:'rót, đổ vào'},
    45: {11:'số gọi cứu hỏa hoặc cấp cứu ở Nhật', 23:'tỉnh giấc, thức giấc', 28:'dù vậy, mặc dù thế'},
    48: {8:'bìa hồ sơ, kẹp tài liệu', 14:'trước thời điểm đó', 16:'tận hưởng, thưởng thức'},
}

def main():
    for lesson in map(int, sys.argv[1:] or range(34,41)):
        data=(FRONTEND/f'japanese/data/vocabulary/{lesson}/lesson.json').read_text(encoding='utf-8-sig')
        entries=[entry for page in json.loads(data)['pages'] for entry in page['entries']]
        lines=(Path(__file__).parent/f'practice/{lesson}.txt').read_text(encoding='utf-8-sig').splitlines()
        assert len(lines)==len(entries),(lesson,len(lines),len(entries))
        output=[]
        for index,(entry,line) in enumerate(zip(entries,lines),1):
            first,*alternates=line.split('||')
            marked,translation=first.split('|')
            target=re.search(r'\[([^\[\]]+)\]',marked)[1]
            head,reading=clean_head(entry,target)
            examples=[(marked,translation),*(tuple(pair.split('|')) for pair in alternates)]
            if len(examples)>=5:
                rendered=[authored_example(*pair,reading=reading) for pair in examples]
            else:
                assert 34<=lesson<=40, (lesson,index,'Need five authored examples')
                examples.extend(list(variants(marked,translation))[1:])
                rendered=[example(*pair) for pair in examples[:5]]
            output.append({'id':index,'lesson':lesson,'word':head,'reading':reading,
                'sourceReading':entry['reading'],'sourceKanji':entry['kanji'],
                'meaning':LESSON_MEANINGS.get(lesson,{}).get(index,entry['meaning']),'note':None,'examples':rendered})
        dest=FRONTEND/f'src/japanese/practice-lessons/{lesson}.json'
        dest.parent.mkdir(exist_ok=True)
        dest.write_text(json.dumps(output,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
        print(lesson,len(output))
if __name__=='__main__':
    main()
