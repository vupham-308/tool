"""Build word spans for guided vocabulary examples from the local Japanese glossary."""
import json
import re
from collections import defaultdict
from pathlib import Path

import fugashi

ROOT=Path(__file__).resolve().parents[2]
TAGGER=fugashi.Tagger()
KANJI=re.compile(r'[一-龯々]')
RUBY=re.compile(r'\{[^{}]+\}')
CONTENT={'名詞','動詞','形容詞','形状詞','副詞','代名詞','連体詞','感動詞'}
SUPPORT={'有る','在る','居る','為る','下さる','成る','ない','無い','です','ます'}

def read(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))

def glossary():
    out={}
    def add(key,meaning):
        meaning=' '.join(meaning.split()).strip()
        if key and meaning and meaning not in {'-','—','?','―'} and not re.search(r'[～－［］]',key):
            out[key]=meaning
    for key,value in read(ROOT/'tools/choukai/vocab-vi.json').items():
        if isinstance(value,str):add(key,value)
    for folder in ('choukai','dokkai','honsatsu'):
        for lesson in range(26,41):
            path=ROOT/f'japanese/data/{folder}/{lesson}/lesson.json'
            if not path.is_file():continue
            for key,value in read(path).get('words',{}).items():
                if isinstance(value.get('vi'),str):add(key,value['vi'])
    for lesson in range(26,41):
        path=ROOT/f'japanese/data/vocabulary/{lesson}/lesson.json'
        for page in read(path)['pages']:
            for item in page['entries']:
                key=item['kanji'].split('\n')[0] or item['reading']
                for name in key.rstrip('。').split('、'):
                    add(name,item['meaning'])
                    tokens=list(TAGGER(name))
                    if tokens and tokens[-1].surface in {'ます','です'}:
                        base=tokens[:-1]
                        last=base[-1].feature if base else None
                        if last:add(''.join(t.surface for t in base[:-1])+(last.orthBase or base[-1].surface),item['meaning'])
    out.update({'石':'đá, viên đá','此処':'ở đây','ここ':'ở đây',
                '図書館':'thư viện','猫':'mèo','犬':'chó','庭':'sân, vườn',
                '子供':'trẻ em','子ども':'trẻ em','騒ぐ':'làm ồn','投げる':'ném',
                '逃げる':'chạy trốn, thoát ra','早い':'sớm','速い':'nhanh','近い':'gần'})
    return out

def examples():
    for number in range(33,41):
        if number==33:
            source=ROOT/'src/japanese/practice33.json'
            linked=read(ROOT/'src/japanese/practice33-context.json')
        else:
            source=ROOT/f'src/japanese/practice-lessons/{number}.json'
            linked={}
        for word in read(source):
            yield from word['examples']
            if str(word['id']) in linked:yield linked[str(word['id'])]

def marks(sentence,words,longest):
    at=0
    indexed=[]
    for token in TAGGER(sentence):
        start=sentence.index(token.surface,at)
        at=start+len(token.surface)
        indexed.append((start,at,token.surface,token.feature))
    ends={end:i+1 for i,(_,end,_,_) in enumerate(indexed)}
    index=0
    while index<len(indexed):
        start,end,surface,feat=indexed[index]
        phrase=next((key for key in longest[surface[0]] if sentence.startswith(key,start)
                     and start+len(key) in ends and start+len(key)>end),None)
        if phrase:
            end=start+len(phrase)
            yield [start,end,words[phrase]]
            index=ends[end]
            continue
        candidates=[surface,feat.orthBase,feat.lemma]
        if feat.pos1 in CONTENT and feat.lemma not in SUPPORT:
            term=next((key for key in candidates if key in words),None)
            if term and (len(surface)>1 or KANJI.search(surface) or feat.pos1 in {'動詞','形容詞'}):
                stop=index+1
                if feat.pos1 in {'動詞','形容詞'}:
                    while stop<len(indexed):
                        next_feature=indexed[stop][3]
                        if next_feature.pos1=='助動詞' or (next_feature.pos1=='助詞' and next_feature.pos2=='接続助詞' and indexed[stop][2] in {'て','で'}):
                            end=indexed[stop][1]
                            stop+=1
                        else:break
                yield [start,end,words[term]]
                index=stop
                continue
        index+=1

def main():
    words=glossary()
    longest=defaultdict(list)
    for key in sorted(words,key=len,reverse=True):
        if len(key)>=2 and not re.search(r'[、。、！？「」『』（）]',key):longest[key[0]].append(key)
    result={}
    for ruby,*_ in examples():
        sentence=RUBY.sub('',ruby)
        result[sentence]=list(marks(sentence,words,longest))
    target=ROOT/'src/japanese/practice-word-marks.json'
    target.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':'))+'\n',encoding='utf8')
    print(len(result),'examples,',sum(bool(items) for items in result.values()),'with glossary marks')

if __name__=='__main__':
    main()
