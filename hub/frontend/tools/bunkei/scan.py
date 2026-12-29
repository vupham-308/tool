"""Prepare private scan assets and Japanese OCR. pip install pymupdf opencv-python-headless onnxruntime"""
import json, sys, hashlib
from pathlib import Path
import pymupdf as fitz
import cv2, numpy as np, onnxruntime as ort

root = Path(__file__).resolve().parents[2]/'japanese/data/.bunkei'
root.mkdir(exist_ok=True)
doc = fitz.open(sys.argv[1])
model = Path(sys.argv[2])
assert hashlib.sha256(model.read_bytes()).hexdigest() == 'e1075a67dba758ecfc7ebc78a10ae61c95ac8fb66a9c86fab5541e33f085cb7a'
opt = ort.SessionOptions()
opt.intra_op_num_threads = 3
rec = ort.InferenceSession(str(model),opt)
chars = [''] + rec.get_modelmeta().custom_metadata_map['character'].splitlines() + [' ']

def runs(mask):
    return np.diff(np.r_[0,mask,0]).nonzero()[0].reshape(-1,2)

def read(img):
    h,w=img.shape
    resized=cv2.resize(img,(max(48,round(w*48/h)),48))
    arr=np.repeat(resized[None,None,:,:],3,axis=1).astype(np.float32)/127.5-1
    scores=rec.run(None,{rec.get_inputs()[0].name:arr})[0][0]
    ids=scores.argmax(1)
    valid=(ids!=0)&(ids!=np.r_[0,ids[:-1]])
    return ''.join(chars[i] for i in ids[valid]),round(float(scores.max(1)[valid].mean()),3) if valid.any() else 0

for n in list(range(1,67))+list(range(69,82)):
    if (root/f'{n}.json').exists():continue
    pix=doc[n].get_pixmap(matrix=fitz.Matrix(2.28,2.28),colorspace=fitz.csGRAY)
    image=np.frombuffer(pix.samples,np.uint8).reshape(pix.height,pix.width)
    cv2.imwrite(str(root/f'{n}.jpg'),image,[cv2.IMWRITE_JPEG_QUALITY,94])
    lines=[]
    for x1,x2 in ([(20,169),(169,320)] if n>=69 else [(12,309)]):
        part=image[:,4*x1:4*x2]
        mask=part<157
        density=mask.sum(axis=1)
        for y,z in runs(density>=4):
            if z-y<12 or z-y>62:continue
            xx=np.where(mask[y:z].sum(0)>1)[0]
            if not len(xx):continue
            a,b=xx.min(),xx.max()+1
            if b-a<12:continue
            # Keep blank lines visible to the recognizer.
            crop=part[max(0,y-3):z+3,max(0,a-3):b+3].copy()
            for start,end in runs((crop<165).sum(0)==0):
                if end-start>52: crop[:,start:end]=255
            txt,score=read(crop)
            if txt: lines.append([round((y+z)/8,1),round(a/4+x1,1),txt,score])
    (root/f'{n}.json').write_text(json.dumps(lines,ensure_ascii=False),encoding='utf8')
    print(n,len(lines),flush=True)
