"""Build the private Bunkei exercise library from scan.py output and verified layout landmarks."""
import json, re, sys
from fugashi import Tagger
from pathlib import Path
from PIL import Image
import numpy as np

here = Path(__file__).resolve().parent
sys.path.insert(0, str(here.parent))
from japanese_spacing import spaced_workbook_prompt
from export_slots import annotate as annotate_export_slots
from words import annotate
data=here.parents[1]/'japanese/data'
src=data/'.bunkei'
dest=data/'bunkei'
dest.mkdir(exist_ok=True)
def save(path, obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,indent=1),encoding='utf8')
def lines(name):return (here/name).read_text(encoding='utf-8-sig').splitlines()
# Page images are used for worksheet export. Answer text is keyed by section and question.
answers=json.loads((src/'answers.json').read_text('utf8'))
texts=json.loads((src/'text.json').read_text('utf8'))
passages={int(k):v for k,v in json.loads((src/'passages.json').read_text('utf8')).items()}
tagger=Tagger()
def ruby(text):
    if '{' in text:return text
    out=[]
    for part in re.split(r'([\s_]+)',text):
        if not part:continue
        if not re.search('[一-龥]',part):
            out.append(part)
            continue
        for node in tagger(part):
            word=node.surface
            kana=getattr(node.feature,'kana',None)
            if not kana or not re.search('[一-龥]',word):
                out.append(word)
                continue
            reading=''.join(chr(ord(ch)-96) if 'ァ'<=ch<='ヶ' else ch for ch in kana)
            tail=''
            while word and reading and word[-1]==reading[-1]:
                tail=word[-1]+tail
                word,reading=word[:-1],reading[:-1]
            out.append(('{'+word+'|'+reading+'}' if word and reading else word)+tail)
    result=''.join(out)
    assert re.sub(r'\{([^|]+)\|[^}]+\}',r'\1',result)==text,(text,result)
    return result

def blanks(pixels, area):
    a,b,left,right=area
    found=[]
    for y in range(int(a*4)+17,int(b*4)):
        mask=(pixels[y,int(left*4):int(right*4)]<215)
        mask=np.convolve(mask.astype('int16'),[1]*5,'same')>0
        for x,z in np.diff(np.r_[0,mask,0]).nonzero()[0].reshape(-1,2):
            if z-x<76:continue
            x,z=int(left*4+x+2),int(left*4+z-2)
            if (pixels[y-15:y-3,x+3:z-3]<180).mean()>.018:continue
            if any(abs(y-yy)<5 and x<zz and z>xx for yy,xx,zz in found):continue
            found.append((y,x,z))
    merged=[]
    for y,x,z in sorted(found,key=lambda t:t[1]):
        for i,(yy,xx,zz) in enumerate(merged):
            if abs(yy-y)<=6 and x-zz<44 and (pixels[min(y,yy)-15:max(y,yy)-3,zz:x]<160).sum()<5:
                merged[i]=((yy+y)//2,xx,max(zz,z))
                break
        else:merged.append((y,x,z))
    return [dict(x=round(x/1099,5),width=round((z-x)/1099,5),y=round(y/1661,5)) for y,x,z in sorted(merged,key=lambda t:(t[0]//24,t[1]))]

tables={3:15,11:13,15:10,17:8,27:8,39:10,53:11}
continuations={(41,0),(61,0),(65,0)}
letters={(6,2):5,(46,1):8,(58,2):6}
reviews={'r1':'26–33','r2':'34–42','r3':'43–50','r4':'26–50'}
lessons={}
for p,line in enumerate(lines('layout.txt'),1):
    id,*groups=line.split()
    unit=lessons.setdefault(id,dict(id=id,title='Ôn tập '+reviews[id] if id in reviews else 'Bài '+id,sections=[],pages=[]))
    (dest/id).mkdir(exist_ok=True)
    image=Image.open(src/f'{p}.jpg')
    pixels=np.asarray(image)
    image.save(dest/id/f'p{p}.jpg',quality=94)
    unit['pages'].append(p)

    def gap(y):
        # Nearest quiet row between two printed Japanese lines, above furigana.
        candidates=range(round(y*4)-10,round(y*4)+9)
        return min(candidates,key=lambda r:(pixels[r,55:1050]<185).sum()+abs(r-y*4)*.3)/4
    for g,group in enumerate(groups):
        top,marks=group.split(':')
        ys=[int(y) for y in marks.split('*')[0].split(',')]
        top=int(top)
        bottom=int(groups[g+1].split(':')[0]) if g+1<len(groups) else 387
        table=p in tables and g==(1 if p==39 else 0)
        if (p,g) not in continuations:
            unit['sections'].append(dict(no=len(unit['sections'])+1,blocks=[]))
        section=unit['sections'][-1]
        start=sum(len(b['items']) for b in section['blocks'])
        block=dict(page=p,items=[])
        section['blocks'].append(block)
        if (p,g) in letters:
            block['passage']=ruby(passages[p])
            for k in range(letters[p,g]):
                label=chr(97+k)
                assert block['passage'].count('['+label+']')==1
                block['items'].append(dict(label=label,cut=bottom,fields=1))
            continue
        data_key=f'{p}.{g+1}'
        content=texts.pop(data_key)
        if content['example']:block['example']=ruby(content['example'])
        if content.get('bank'):block['bank']=ruby(content['bank'])
        if table:block['table']=True
        if (p,g)==(9,1):
            name='room.png'
            image.crop((107,576,962,1111)).save(dest/id/name)
            block['illustration']=dict(file=name,alt='Căn phòng dùng cho các câu 1–6')
        right={ (21,2):208, (27,2):200, (28,1):167, (29,1):199,
                (35,1):205, (45,1):205, (66,0):151 }.get((p,g),260)
        left=113 if (p,g)==(37,1) else 18
        cuts=[gap(y-7.2) for y in ys]+[bottom]
        questions=content['questions']
        assert len(questions)==(tables[p] if table else len(ys)),data_key
        for k,text in enumerate(questions):
            assert text.strip(),(data_key,k)
            fields=max(text.count('_')+text.count('〔'),1)
            assert text.count('〔')==text.count('〕') and text.count('（')==text.count('）'),(data_key,k,text)
            cut=bottom if table else cuts[k+1]
            prompt = ruby(text).replace('_','（　）')
            item=dict(label=str(start+k+1),cut=cut,fields=fields,
                      text=prompt.replace('\n',''),textDisplay=spaced_workbook_prompt(prompt, tagger))
            if (p,g) in ((24,2),(26,2),(66,1)):item['options']=['○','×']
            if (p,g)==(66,0):item['options']=list('acdefghijk')
            if not table:
                slots=blanks(pixels,[cuts[k],cut,left,right])
                if len(slots)==fields:item['slots']=slots
            if p==1 and g==0:
                centers=[[66,106],[61],[61],[142],[85,115,161]][k]
                item['slots']=[dict(x=(x-6)/274.75,width=12/274.75,y=(ys[k]+3)/415.25) for x in centers]
            block['items'].append(item)
for id,lesson in lessons.items():
    (dest/id).mkdir(exist_ok=True)
    for section in lesson['sections']:
        key=f"{id}.{section['no']}"
        answer_rows=answers.pop(key)
        labels=[item['label'] for block in section['blocks'] for item in block['items']]
        assert set(answer_rows)==set(labels),(key,labels,list(answer_rows))
        assert all(answer_rows[label].strip() for label in labels),key
        section['solutions']=[dict(label=label,text=ruby(answer_rows[label])) for label in labels]
    save(dest/id/'lesson.json',annotate(annotate_export_slots(lesson)))
assert not answers,answers.keys()
assert not texts,texts.keys()
print(len(lessons),'units',sum(len(lesson['sections']) for lesson in lessons.values()),'sections')
save(dest/'index.json',[dict(id=id,title=u['title']) for id,u in lessons.items()])
