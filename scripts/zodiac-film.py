"""Render an event reconstruction from normalized recordings and verified local stems."""
import sys,os,json,math,wave,subprocess,importlib,re,functools,hashlib,difflib,shutil
from pathlib import Path as P
from PIL import Image, ImageDraw, ImageFont, ImageOps,ImageEnhance
import numpy as np
v=importlib.import_module('zodiac-v2')
from video_workflow import replay_variant
from game_numbers import number_tokens,normalize_reading,spoken_text
from mix_redub import srt
FPS=24
FF=next(P('.video-venv/Lib/site-packages/imageio_ffmpeg/binaries').glob('ffmpeg*.exe')).resolve()
ASSET=P('assets/zodiac')
gold='#FFCF76';teal='#92EADA';white='#F7F6FF';pale='#BFCAE8';ink='#10152D'
@functools.lru_cache(None)
def font(pt,bold=True):return ImageFont.truetype('C:/Windows/Fonts/msyh'+('bd' if bold else '')+'.ttc',pt)
def put(x,y,txt,size=42,fill=white,width=940,bold=True):
 txt=str(txt)
 while font(size,bold).getlength(txt)>width and size>23:size-=1
 assert font(size,bold).getlength(txt)<=width,txt
 draw.text((x,y),txt,font=font(size,bold),fill=fill,anchor='mm')
def panel(x,y,w,h,fill,outline=None,r=25):
 draw.rounded_rectangle((x,y,x+w,y+h),r,fill=fill,outline=outline,width=3)
@functools.lru_cache(64)
def pic(key,w,h):
 im=ImageOps.fit(Image.open(ASSET/(key+'.webp')).convert('RGB'),(w,h),centering=(.5,.31))
 mask=Image.new('L',im.size,0); ImageDraw.Draw(mask).rounded_rectangle((0,0,w-1,h-1),radius=min(45,w//5),fill=255)
 return im,mask
def face(key,x,y,w,h):
 a,m=pic(key,w,h);im.paste(a,(x,y),m)
def wrap(text,n=16):
 parts=re.findall(r'\d+\s*号?|\d+|.',text)
 lines=[];line=''
 for token in parts:
  if len(line+token)>n and token not in '，。！？、；：”）》,.?!':
   lines.append(line);line=''
  line+=token
 return lines+([line] if line else [])
def pages(text):
 lines=wrap(text)
 count=max(1,math.ceil(len(lines)/3))
 return [lines[round(i*len(lines)/count):round((i+1)*len(lines)/count)] for i in range(count)]
def base_image():
 stage=ImageOps.fit(Image.open(ASSET/'stage.webp').convert('RGB'),(1080,1920))
 return Image.blend(stage,Image.new('RGB',stage.size,'#0A1027'),.64)
base=base_image()
def cover(cast,seats,title):
 global draw,im
 im=base.crop((0,0,1080,1440));draw=ImageDraw.Draw(im)
 put(540,95,'十二星座狼人杀  /  猜狼现场',43,teal)
 put(540,244,title[0],99);put(540,380,title[1],110,gold)
 for i,k in enumerate(seats):
  x=50+i*500;person=cast[k];face(person['id'],x,540,474,649)
  panel(x+45,1135,384,98,ink,gold if not i else teal)
  put(x+237,1180,f"{k+1} 号   {person['name']}",50)
 put(540,1323,'看完发言，先选一票',47,white)
 return im
def canvas(cast,e,lines,page,total,votes,pov,code,mode,story,seats,emo):
 global draw,im
 im=base.copy();draw=ImageDraw.Draw(im)
 kind=e['kind'];active=e.get('seat') if kind=='dialogue' else e.get('voter')
 roles=e.get('revealedRoles')
 put(540,86,'Z O D I A C     /     狼 人 杀',36,teal)
 put(540,192,'十二星座狼人杀',78)
 label='上帝视角' if pov=='god' else '猜狼视角'
 section={'question':'投票前竞猜','intro':'本集看点','winner':'终局回看','dialogue':'遗言' if e.get('stage')=='lastWords' else 'PK 发言' if e.get('stage')=='pk' else '玩家发言','vote-reveal':'逐票公开','vote-summary':'票型汇总','hunter-result':'公开技能'}.get(kind,'现场记录')
 put(540,290,label+'    /    第 '+str(e['round'])+' 轮    /    '+section,38,pale)
 for p in cast:
  i=p['seat'];x=61 if i<6 else 856;y=367+i%6*172
  color=gold if i==active else '#747DA8'
  panel(x-5,y-4,170,157,ink,color,22)
  face(p['id']+'-thumb',x+12,y+1,136,106)
  panel(x-9,y-8,60,52,gold if i==active else ink,color,13)
  put(x+21,y+16,i+1,32,ink if i==active else white)
  status=(roles[i] if roles else ('弃票' if votes[i] is None else '投 '+str(votes[i]+1)+' 号') if i in votes else p.get('role',p['name']))
  put(x+80,y+126,status,31,gold if roles or i in votes else white,159)
 if kind=='dialogue':
  p=cast[active]
  panel(261,399,558,733,ink,gold,46);face(p['id'],268,406,544,719)
  panel(310,1066,460,100,ink,gold,26)
  put(540,1111,str(active+1)+' 号   '+p['name'],55)
  put(540,1230,p['sign']+'   /   '+emo,39,teal)
  put(540,1311,'玩家陈述  ·  身份待核',31,pale)
 elif kind in ['intro','question']:
  for j,k in enumerate(seats):
   x=256+j*295;face(cast[k]['id'],x,447,275,407)
   panel(x+27,805,220,78,ink,gold)
   put(x+137,840,str(k+1)+' 号',42)
  title=('你会投谁？','先做判断') if kind=='question' else (('全桌只投出','一票') if story=='single' else ('连续复投','仍然平票') if story=='repeat-pk' else ('回看发言','核对票型')) if mode!='full_game' else ('十二席','全局回放')
  put(540,1025,title[0],75,white,535);put(540,1188,title[1],104,gold,538)
  put(540,1320,'请在唱票前做出选择' if kind=='question' else '真实对局  ·  事件重绘',36,pale,530)
 elif kind in ['vote-reveal','vote-summary']:
  panel(256,405,568,900,ink,'#5D6A9B',38)
  put(540,510,'PK 复投' if e.get('stage')=='pk' else '首轮投票' if e['round']==1 else '本轮首投',57,teal)
  counts={i:list(votes.values()).count(i) for i in set(votes.values())}
  ordered=sorted(counts,key=lambda i:(i is None,-counts[i],i if i is not None else 99))
  if kind=='vote-reveal':
   put(540,675,str(e['voter']+1)+' 号',78)
   put(540,830,'弃票' if e['target']==None else '投给 '+str(e['target']+1)+' 号',79,gold,510)
   put(540,1030,'已公开   '+str(len(votes))+'   票',45,pale)
   put(540,1180,'其中弃票   '+str(counts.get(None,0)),42,pale)
  else:
   for j,i in enumerate(ordered):
    y=660+j*min(145,540//max(len(ordered),1))
    put(395,y,'弃票' if i is None else str(i+1)+' 号',47,white,220)
    put(680,y,str(counts[i])+' 票',54,gold,207)
    panel(320,y+52,round(432*counts[i]/max(counts.values())),10,teal if i is None else gold,r=5)
   put(540,1227,'共 '+str(len(votes))+' 张有效选票',39,pale)
 elif kind=='winner':
  put(540,510,'终局回看',55,teal)
  put(540,667,e['text'].split('。')[0],73,gold,550)
  for j,k in enumerate(seats):
   x=264+j*283;face(cast[k]['id'],x,790,266,334)
   put(x+133,1190,f'{k+1} 号 · '+roles[k],41,white,264)
  put(540,1325,'身份已公开',39,pale)
 else:
  put(540,615,'第 '+str(e['round'])+' 轮',54,teal)
  put(540,790,{'exile':'投票放逐','no-exile':'无人放逐','hunter-result':'猎人开枪','night':'入夜','dawn':'天亮','discussion':'开始讨论','pk':'进入复投','voting':'开始投票'}.get(kind,'现场回放'),76,gold,540)
  if kind in ['exile','hunter-result']:
   put(540,990,'  →  '.join(n+' 号' for n in re.findall(r'(\d+)\s*号',e['text'])),74,white,530)
 panel(48,1423,984,361,'#101630','#717DB3',42)
 put(540,1481,section+('    '+str(page+1)+' / '+str(total) if total>1 else ''),35,teal)
 for j,line in enumerate(lines):put(540,1631+(j-(len(lines)-1)/2)*73,line,54,white,908)
 put(540,1846,'事件重绘   /   '+('原局' if mode=='full_game' else '节选')+'   /   临时声轨     '+code,30,pale,962,False)
 return im
def timing(e,pg,n,asr):
 if len(pg)==1:return [0,n]
 weights=[max(1,len(normalize_reading(''.join(x)))) for x in pg]
 offsets=np.cumsum(weights)
 bound=[0];ref=normalize_reading(e['text'])
 heard='';positions=[]
 for token,start,stop in (asr or {}).get('words',[]):
  units=normalize_reading(token);heard+=units
  positions.extend(np.linspace(start,stop,len(units),endpoint=False))
 points={0:0,len(ref):n}
 for m in difflib.SequenceMatcher(None,ref,heard,autojunk=False).get_matching_blocks():
  for k in range(m.size):
   if m.a+k:points[m.a+k]=positions[m.b+k]*FPS
 for j,k in enumerate(offsets[:-1]):
  a=sorted(points);cut=round(float(np.interp(k,a,[points[i] for i in a])))
  bound.append(max(bound[-1]+1,min(cut,n-len(pg)+j+1)))
 return bound+[n]
def choose(events,topic,mode):
 byid={e['id']:e for e in events}
 chain=[byid[x] for x in topic['sourceEventIds']]
 if mode=='full_game':return events
 if topic['type']=='single':
  b=next(e for e in chain if e['kind']=='vote-reveal')
  return [e for e in events if e['id'] in topic['sourceEventIds'] and (mode!='short_clip' or e['kind']!='dialogue' or e['seat']==b['voter'] and e['round']==b['round']) or
   e['round']==b['round'] and (e['kind']=='vote-reveal' or mode=='highlights' and e['kind']=='dialogue' and (e['sequence']>=chain[0]['sequence'] or e['seat']==b['target']))]
 if topic['type']=='repeat-pk':
  groups=[(e['round'],e['stage']) for e in chain if e['kind']=='vote-summary']
  return [e for e in events if e in chain or e['kind']=='vote-reveal' and (e['round'],e['stage']) in groups]
 if topic['type']=='cross-round-reversal':
  groups={(e['round'],e.get('stage')) for e in chain if e['kind']=='vote-summary'}
  rounds={e['round'] for e in chain if e['kind']=='vote-summary'}
  return [e for e in events if e in chain or e['kind']=='vote-reveal' and (e['round'],e.get('stage')) in groups or e['kind']=='dialogue' and e['round'] in rounds]
 if topic['type']=='decisive-shot':
  return chain
 groups={(e['round'],e.get('stage')) for e in chain if e['kind']=='vote-summary'}
 return [e for e in events if e in chain or e['kind']=='vote-reveal' and (e['round'],e.get('stage')) in groups]
def render(inputs,stems,topics,folder,key,mode,pov,topic_id=None):
 d=folder;d.mkdir(parents=True,exist_ok=False)
 code=d.name
 t=v.read(inputs/key/'transcript.json');replay=v.read(inputs/key/(pov+'.json'))
 cast=replay['players'];ev=replay['events'];candidates=v.read(topics/(key+'.json'))['items']
 topic=next((x for x in candidates if x['id']==topic_id),None) if topic_id else candidates[0]
 if not topic:raise ValueError('所选主题已失效，请返回网页重新选择')
 story=topic['type']
 selected=choose(ev,topic,mode)
 sources=[e for e in selected if e['id'] in topic['sourceEventIds']]
 if story=='single':
  decisive=next(e for e in sources if e['kind']=='vote-reveal' and e['target']!=None)
  context=next(e for e in sources if e['kind']=='dialogue')
  seats=[decisive['voter'],decisive['target']]
  title='全桌只投出一票，你会跟吗？'
 elif story=='decisive-shot':
  shooter=topic['sourceFacts']['shooter'];target=topic['sourceFacts']['target'];seats=[shooter-1,target-1]
  title='出局之后，猎人会开枪吗？'
 else:
  seats=list(dict.fromkeys(e['seat'] for e in selected if e['kind']=='dialogue'))[:2]
  title=topic['title']
 if mode=='full_game':title='十二星座狼人杀 · 全局回看'
 if mode=='short_clip' and story=='single':title='只出一票，谁会被放逐？'
 selectedIds={e['id'] for e in selected};filtered={e['id'] for e in replay['excluded']}
 cuts=[dict(id=e['id'],reason='权限过滤' if e['id'] in filtered else '保留' if e['id'] in selectedIds else '节选，非本段证据链',source=[e['startedMs'],e['endedMs']]) for e in t['entries']]
 variant=replay_variant(t,'xhs',mode,pov,cuts,code)
 variant.update(title=title,source='原始事件重绘',asset_sha256={p.name:v.digest(p) for p in ASSET.glob('*.webp')},
  audio='沿用已核准本地声轨' if (stems/'asr.json').exists() else '离线静音声轨预览，未生成配音',
  topic=topic['type'],topic_id=topic['id'],topic_score=topic['score'],topic_evidence=topic['sourceEventIds'],
  topic_facts=topic.get('sourceFacts'),topic_reveal_event=topic.get('revealsAtEventId'),audioAuthorization='unconfirmed',releaseReady=False)
 v.save(d/'edition.json',variant)
 if story=='single' and mode=='highlights':
  titles=[(title,'全桌只投出','一票，你跟吗？'),('为什么质疑一个人，却把票投给另一个？','追问之后','票投给了谁？'),('一票放逐之后，回听这一句','一票放逐','谁打破沉默？')]
  v.save(d/'titles.json',dict(edition=code,selected=None,candidates=[dict(title=x,cover=[y,z],firstFrame='原局争议双方同框，暂不显示身份',evidence=topic['sourceEventIds']) for x,y,z in titles]))
  poster=cover(cast,seats,titles[0][1:]);poster.save(d/'cover.jpg',quality=96);poster.resize((270,360)).save(d/'thumbnail.jpg')
  ImageOps.fit(poster,(360,360)).save(d/'square-review.jpg')
  (d/'文案.md').write_text('# '+title+'\n\n第 '+str(decisive['round'])+' 轮，'+str(seats[0]+1)+' 号追问了 '+str(context['seat']+1)+' 号。听完你会投谁，还是弃票？\n\n十二席 AI 对局节选。四狼、四民、预言家、女巫、猎人、守卫，无警长。先看唱票，再听当事人下一轮的解释。\n\n#狼人杀 #十二星座 #推理游戏\n\n'+code+' · 小红书本地预览 · 封面及 AI 内容声明待平台确认。',encoding='utf8')
 ordered=[dict(id='intro',kind='intro',round=selected[0]['round'],text=title)]
 ask=False
 for e in selected:
  if not ask and mode!='full_game' and story=='decisive-shot' and e['kind']=='hunter-result':
   ordered.append(dict(id='question',kind='question',round=e['round'],text='猎人会开枪吗？请先做判断，再看公开结果。'))
   ask=True
  elif not ask and mode!='full_game' and e['kind']=='vote-reveal' and (story in ('single','cross-round-reversal') or e.get('stage')=='initial' and story=='repeat-pk'):
   question='轮到你了。投给谁，还是弃票？' if story=='single' else '这一轮的票型会怎样展开？' if story=='cross-round-reversal' else '平票后，你会改投谁？'
   ordered.append(dict(id='question',kind='question',round=e['round'],text=question))
   ask=True
  ordered.append(e)
 em=json.loads(subprocess.check_output(['node','-e',"const f=require('./emotion.cjs');console.log(JSON.stringify(JSON.parse(require('fs').readFileSync(0,'utf8')).map(text=>f.deriveEmotion({text}))))"],input=json.dumps([e['text'] for e in ordered]).encode()))
 if os.getenv("ZODIAC_EMOTIONS")=="0":em=["neutral"]*len(em)
 emotion={'neutral':'陈述','suspicious':'追问','tense':'紧张','hurt':'委屈','surprised':'惊讶','smug':'得意'}
 frames=d/'frames';frames.mkdir()
 voices={e['id']:(source,e) for source in [stems,stems/'retakes'] if (source/'asr.json').exists() for e in v.read(source/'asr.json')}
 cursor=0;timeline=[];cues=[];mix=[];votes={};prior=None;clocks={}
 for i,e in enumerate(ordered):
  k=e['kind'];eid=e['id'];text=e['text']
  if k=='vote-reveal':
   pair=(e['round'],e['stage'])
   if pair!=prior:votes={}
   votes[e['voter']]=e['target'];prior=pair
  elif k!='vote-summary':votes={}
  clip=None;asr=None;rate=24000
  if eid in voices:
   src,asr=voices[eid];wav=src/'voice'/(eid+'.wav')
   assert v.digest(wav)==asr['sha'] and asr['text']==text
   with wave.open(str(wav)) as h:
    assert h.getframerate()==rate
    clip=np.frombuffer(h.readframes(h.getnframes()),dtype='<i2').copy()
  units=len(normalize_reading(text))
  seconds={'intro':3,'question':5,'vote-reveal':1.05,'vote-summary':4.3,'winner':6,'exile':3.4,'no-exile':2.9,'hunter-result':5.1}.get(k,max(2.3,units/5.2))
  if clip is not None:seconds=max(3 if k!='dialogue' else 0,len(clip)/rate+.12,seconds if k!='dialogue' else 0)
  n=math.ceil(seconds*FPS);start=cursor/FPS;end=(cursor+n)/FPS
  category='片头' if k=='intro' else '等待' if k=='question' else '投票' if k.startswith('vote') else '人声' if clip is not None else '字幕过渡'
  clocks[category]=clocks.get(category,0)+n
  buf=np.zeros(n*1000,dtype='<i2')
  if clip is not None:buf[:len(clip)]=clip
  mix.append(buf)
  row=dict(id=eid,text=text,kind=k,start=start,end=end,round=e['round'],sourceStart=e.get('startedMs'),sourceEnd=e.get('endedMs'),seat=e.get('seat'),voter=e.get('voter'),target=e.get('target'),stage=e.get('stage'),audio=clip is not None,emotion=em[i] if k=='dialogue' else None,visual='中性立绘，语态标签为公开文字推断',expected_numbers=number_tokens(text))
  if clip is not None:
   raw=v.read(wav.with_suffix('.json'));speed=units/raw['duration']
   row.update(voice=raw['voice'],voiceSource=asr['sha'],spoken=raw['spoken_text'],rawLength=raw['duration'],cps=speed,speedFactor=1,rateVsReference=speed/5.2,recognized=asr['recognized'],numberMatch=asr['matched'],reviewReasons=[msg for bad,msg in [(not asr['matched'],'报号待听'),(speed>7.8 or speed<5.2*2/3,'语速'),(asr['onset']>.35,'起音'),(asr['tail']>.2,'尾部空白')] if bad])
  timeline.append(row)
  pg=pages(text);bounds=timing(e,pg,n,asr)
  for j,lines in enumerate(pg):
   file=f'{len(cues):04}.jpg'
   frame=canvas(cast,e,lines,j,len(pg),votes,pov,code,mode,story,seats,emotion[em[i]])
   frame.save(frames/file,quality=94,subsampling=0)
   cues.append(dict(id=eid,file=file,start=cursor+bounds[j],end=cursor+bounds[j+1],text=''.join(lines)))
  cursor+=n
 print(d,cursor/FPS,'sec',len(cues),'cues',flush=True)
 with wave.open(str(d/'temp.wav'),'wb') as f:
  f.setparams((1,2,24000,0,'NONE',''));f.writeframes(np.concatenate(mix).tobytes())
 v.save(d/'timeline.json',dict(edition=code,fps=FPS,duration=cursor/FPS,items=timeline,cues=cues,categories={k:n/FPS for k,n in clocks.items()}))
 v.save(d/'audio-review.json',dict(edition=code,items=[r for r in timeline if r['audio']],humanReview=None))
 (d/'subtitles.srt').write_text(''.join(f"{i+1}\n{srt(c['start']/FPS)} --> {srt(c['end']/FPS)}\n{c['text']}\n\n" for i,c in enumerate(cues)),encoding='utf8')
 (d/'frames.txt').write_text(''.join(f"file 'frames/{c['file']}'\noption framerate {FPS}\nduration {(c['end']-c['start'])/FPS:.9f}\n" for c in cues)+f"file 'frames/{cues[-1]['file']}'\noption framerate {FPS}\n",encoding='utf8')
 subprocess.run([str(FF),'-nostdin','-loglevel','error','-f','concat','-safe','0','-i','frames.txt','-i','temp.wav','-vf',f'fps={FPS},format=yuv420p','-c:v','libx264','-preset','veryfast','-threads','5','-crf','18','-t',str(cursor/FPS),'-c:a','aac','-b:a','160k','-movflags','+faststart','preview.mp4'],cwd=d,check=True)
if __name__=='__main__':
 source,stems,topics,folder,key,mode,pov=sys.argv[1:8]
 topic_id=sys.argv[8] if len(sys.argv)>8 else None
 render(P(source),P(stems),P(topics),P(folder),key,mode,pov,topic_id)

