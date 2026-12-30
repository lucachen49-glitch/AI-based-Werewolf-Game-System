import sys,subprocess,av,cv2,json
from pathlib import Path
from PIL import Image
root=Path(sys.argv[1])
def inspect(d):
 data=json.loads((d/'proof.json').read_text(encoding='utf8'))
 job=data['job']
 disk=json.loads((d/job['id']/'transcript.json').read_text(encoding='utf8'))
 assert job['capture']['cropped'] and job['complete'] and disk['complete'] and disk['perspective']==job['perspective']
 expected=data['frames']
 assert [pg['text'] for e in disk['entries'] for pg in e['captionPages']]==[e['text'] for e in expected]
 assert len(expected)>16
 video=next(d.glob('*'+job['id']+'.mp4'))
 actual=[]
 with av.open(str(video)) as c:
  for frame in c.decode(video=0):
   assert (frame.width,frame.height)==(1080,1920)
   if len(actual)>=len(expected):continue
   e=expected[len(actual)]
   pg=[pg for row in disk['entries'] for pg in row['captionPages']][len(actual)]
   if frame.time<pg['firstMs']/1000-.12:continue
   reference=cv2.imread(str(d/('ref-'+str(len(actual))+'.png')),0)
   rect=d/('rect-'+str(len(actual))+'.json')
   if rect.exists():
    crop=json.loads(rect.read_text());b=crop['box'];w,h=crop['viewport']
    sy,sx=reference.shape[0]/h,reference.shape[1]/w
    reference=reference[round(b['y']*sy):round((b['y']+b['height'])*sy),round(b['x']*sx):round((b['x']+b['width'])*sx)]
   ref=cv2.resize(reference,(360,640))[535:583,30:330]
   img=cv2.resize(frame.to_ndarray(format='gray'),(360,640))
   match=cv2.matchTemplate(img[528:590,24:336],ref,cv2.TM_CCOEFF_NORMED).max()
   if match<.78:continue
   assert frame.time<pg['lastMs']/1000+.1,(frame.time,e['at'])
   assert len(e['boxes'])==13 and all(min(x,y)>=0 and x+w<=1 and y+h<=1 for x,y,w,h in e['boxes'])
   img=frame.to_ndarray(format='gray')
   upper=cv2.resize(img,(405,720))[:88]
   template=cv2.imread(str(root/'N1-360.jpg'),0)[:88]
   corr=float(cv2.matchTemplate(upper,template,cv2.TM_CCOEFF_NORMED)[0,0])
   assert corr<.43,'录到顶栏'
   for index in range(13):
    x,y,w,h=e['boxes'][index]
    region=img[round(y*1920):round((y+h)*1920),round(x*1080):round((x+w)*1080)]
    assert region.std()>12 and region.max()>170,(index,region.std(),e['text'])
   path=f'page-{len(actual):02}.jpg'
   frame.to_image().save(d/path,quality=92)
   actual.append(dict(file=path,id=e['id'],source=e['source'],pts=frame.time,match=float(match),caption=e['text'],toolbar=corr))
 assert len(actual)==len(expected),(len(actual),len(expected))
 (d/'check.json').write_text(json.dumps(actual,ensure_ascii=False,indent=2),encoding='utf8')
 im=Image.new('RGB',(5*270,480))
 for j,k in enumerate([0,len(actual)-15,len(actual)-14,len(actual)-2,len(actual)-1]):
  im.paste(Image.open(d/actual[k]['file']).resize((270,480)),(270*j,0))
 im.save(d/'index.jpg',quality=95)
for route,pov,z in [('manual','public','1'),('manual','god','1.25'),('batch','god','1'),('batch','public','1.25')]:
 d=root/'captures'/(route+'-'+pov)
 if not (d/'proof.json').exists():subprocess.run(['node','scripts/capture-zodiac.cjs',str(root),route,pov,z],check=True,timeout=120)
 inspect(d)
 print(d,'decoded',flush=True)
