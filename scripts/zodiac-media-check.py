"""Verify rendered MP4 frames and source-event mapping. Does not approve release."""
from pathlib import Path as P
import json,re,csv,math,hashlib
import av,cv2,numpy as np
from PIL import Image
def read_image(path, flags=cv2.IMREAD_UNCHANGED):
 # OpenCV's Windows path reader can reject the non-ASCII media root. Decode
 # through bytes so the real source frames remain addressable without copying.
 data=np.fromfile(str(path),dtype=np.uint8)
 return cv2.imdecode(data,flags) if data.size else None
def read(p):return json.loads(P(p).read_text(encoding='utf-8-sig'))
def digest(p):
 h=hashlib.sha256()
 with open(p,'rb') as f:
  for b in iter(lambda:f.read(2**20),b''):h.update(b)
 return h.hexdigest()
def save(p,x):P(p).write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding='utf8')
def validate_map(timeline,source,full=False):
 byid={e['id']:e for e in source['events']}
 ids=[];previous=-1
 for row in timeline['items']:
  if row['id'] in ('intro','question'):continue
  e=byid[row['id']];ids.append(e['id'])
  assert e['sequence']>previous,('order',e['id']);previous=e['sequence']
  assert row['text']==e['text'],('text',e['id'])
  assert row['kind']==e['kind']
  assert all(row[k]==e.get(k) for k in ('seat','voter','target','stage','round')),('ballot',e['id'])
  assert row['sourceStart']==e['startedMs'] and row['sourceEnd']==e['endedMs']
 if full:assert ids==list(byid),('coverage',len(ids),len(byid))
 assert len(set(ids))==len(ids)
 for e in timeline['items']:
  pages=[c for c in timeline['cues'] if c['id']==e['id']]
  assert ''.join(c['text'] for c in pages)==e['text'],('missing page',e['id'])
  assert pages[0]['start']==round(e['start']*timeline['fps'])
  assert pages[-1]['end']==round(e['end']*timeline['fps'])
 assert all(a['end']==b['start'] for a,b in zip(timeline['cues'],timeline['cues'][1:]))
 return ids
def validate_srt(path,cues,fps):
 text=P(path).read_text(encoding='utf8').strip().split('\n\n')
 assert len(text)==len(cues)
 def parse(t):
  h,m,s,ms=map(int,re.split('[:,]',t));return h*3600+m*60+s+ms/1000
 err=0
 for i,(piece,c) in enumerate(zip(text,cues)):
  n,stamp,*lines=piece.splitlines();a,b=stamp.split(' --> ')
  assert int(n)==i+1 and ''.join(lines)==c['text']
  err=max(err,abs(parse(a)-c['start']/fps),abs(parse(b)-c['end']/fps))
 assert err<=.001,err
 return err
def compare(image,ref):
 # Shared pixels are measured separately in the caption and all twelve seats.
 a=cv2.resize(image,(540,960));b=cv2.resize(ref,(540,960))
 diff=float(np.abs(a.astype('float32')-b).mean())
 caption=float(cv2.matchTemplate(a[749:886,27:513],b[749:886,27:513],cv2.TM_CCOEFF_NORMED)[0,0])
 seats=max(float(np.abs(a[184:693,x:x+83].astype('float32')-b[184:693,x:x+83]).mean()) for x in (28,427))
 return caption,diff,seats
def validate_video(folder,timeline):
 folder=P(folder);fps=timeline['fps'];cues=timeline['cues']
 references=[read_image(folder/'frames'/c['file'],0) for c in cues]
 assert all(r is not None for r in references)
 samples={};boundaries={};wanted={}
 for i,c in enumerate(cues):
  for f in set([c['start'],c['start']+1,c['end']-1]):
   wanted.setdefault(f,[]).append(i)
 with av.open(str(folder/'preview.mp4')) as c:
  v=c.streams.video[0];v.thread_type='AUTO';v.thread_count=2
  assert (v.width,v.height)==(1080,1920) and v.codec_context.name=='h264'
  assert float(v.average_rate)==fps and c.streams.audio[0].codec_context.name=='aac'
  previous=-1;count=0
  for f in c.decode(v):
   n=round(f.time*fps)
   assert n==count and f.time>previous,('pts',count,f.time)
   previous=f.time;count+=1
   if n not in wanted:continue
   image=cv2.cvtColor(f.to_ndarray(format='bgr24'),cv2.COLOR_BGR2GRAY)
   for i in wanted[n]:
    caption,diff,seats=compare(image,references[i])
    if caption>=.97 and diff<4 and seats<4:
     samples.setdefault(i,[]).append(dict(frame=n,pts=f.time,caption=caption,difference=diff,seats=seats))
   if n%fps==0:pass
  assert count==round(timeline['duration']*fps)==v.frames,('frames',count,timeline['duration']*fps)
  assert len(samples)==len(cues),('missing visual page',set(range(len(cues)))-samples.keys())
  assert all(any(cues[i]['start']<=a['frame']<=cues[i]['start']+1 for a in xs) for i,xs in samples.items()),'boundary later than one frame'
 with av.open(str(folder/'preview.mp4')) as c:
  a=c.streams.audio[0];samplesAudio=0;peak=0;energy=0
  for f in c.decode(a):
   arr=f.to_ndarray();samplesAudio+=f.samples;peak=max(peak,float(np.abs(arr).max()));energy+=float((arr*arr).sum())
  assert abs(samplesAudio/a.rate-timeline['duration'])<.08
  assert peak<1,peak
 strip=Image.new('RGB',(6*270,480))
 positions=np.linspace(0,len(cues)-1,6).round().astype(int)
 for j,i in enumerate(positions):strip.paste(Image.open(folder/'frames'/cues[i]['file']).resize((270,480)),(270*j,0))
 strip.save(folder/'keyframes.jpg',quality=95)
 return dict(frames=count,pages=len(samples),pagesEvidence=samples,audioSamples=samplesAudio,peak=peak,energy=energy)
def inspect(folder,source):
 folder=P(folder);t=read(folder/'timeline.json');ed=read(folder/'edition.json')
 assert ed['edition']==t['edition']==folder.name and not ed['releaseReady'] and not ed['humanReviewed']
 ids=validate_map(t,source,ed['content_mode']=='full_game')
 assert [e['id'] for e in ed['cuts'] if e['reason']=='保留']==ids
 err=validate_srt(folder/'subtitles.srt',t['cues'],t['fps'])
 report=validate_video(folder,t)
 with (folder/'source-map.csv').open('w',encoding='utf-8-sig',newline='') as f:
  writer=csv.DictWriter(f,fieldnames=['edition','id','kind','round','sourceStart','sourceEnd','start','end','voter','target','audio'])
  writer.writeheader()
  for e in t['items']:writer.writerow({k:e.get(k,t['edition'] if k=='edition' else None) for k in writer.fieldnames})
 audio=[e for e in t['items'] if e['audio']]
 asr=read(folder/'asr.json') if (folder/'asr.json').exists() else []
 if asr:
  assert [e['id'] for e in asr]==[e['id'] for e in audio]
  assert all(e['sha']==digest(folder/'preview.mp4') for e in asr)
 pending=[dict(id=e['id'],text=e['text'],heard=e['recognized']) for e in asr if not e['matched']]
 report.update(edition=t['edition'],duration=t['duration'],dimensions=[1080,1920],fps=t['fps'],source=ed['source'],retained=len(ids),excluded=len([x for x in ed['cuts'] if x['reason']=='权限过滤']),srtErrorMs=err*1000,audioLines=len(audio),captionOnly=len(t['items'])-len(audio),asrLines=len(asr),asrDisagreements=pending,humanReviewed=False,releaseReady=False,hashes={p.name:digest(p) for p in (folder/'preview.mp4',folder/'subtitles.srt',folder/'edition.json',folder/'timeline.json')},categories=t['categories'])
 save(folder/'check.json',report)
 (folder/'review.md').write_text('# '+t['edition']+' 本地预览验收\n\n'+
  '原始事件重绘，未修复原六局录屏缺失的像素。\n\n'+
  f"{report['frames']} 帧完整解码，{report['pages']} 页字幕与实际 MP4 比对。字幕序列化误差 {report['srtErrorMs']:.4f} 毫秒，逐页边界偏差不超过一帧。\n\n"+
  f"本地临时人声 {len(audio)} 句，字幕专用 {report['captionOnly']} 段。最终混音独立识别 {len(asr)} 句，其中 {len(pending)} 句有号码分歧。无独立识别的版本仍待音频复核。\n\n"+
  '未连续人工试听，最终配音、盲听、封面选择、平台预览和发布批准待完成。releaseReady=false。\n',encoding='utf8')
 return report
