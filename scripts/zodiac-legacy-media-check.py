import json,sys,hashlib
from pathlib import Path
import av
root=Path(sys.argv[1]);out=[]
for folder in sorted(root.iterdir()):
 if not folder.is_dir():continue
 video=folder/'preview.mp4'; srt=folder/'subtitles.srt'; tl=json.loads((folder/'timeline.json').read_text(encoding='utf8')); ed=json.loads((folder/'edition.json').read_text(encoding='utf8'))
 with av.open(str(video)) as c:
  v=c.streams.video[0]; a=c.streams.audio[0] if c.streams.audio else None; rate=float(v.average_rate); n=sum(1 for _ in c.decode(v))
 with av.open(str(video)) as c:
  a=c.streams.audio[0] if c.streams.audio else None; audios=sum(f.samples for f in c.decode(a)) if a else 0
 lines=[x for x in srt.read_text(encoding='utf8').strip().split('\n\n') if x]
 h=hashlib.sha256(video.read_bytes()).hexdigest()
 out.append({'name':folder.name,'video':str(video),'sha256':h,'frames':n,'durationSec':tl['duration'],'dimensions':[v.width,v.height],'fps':rate,'videoCodec':v.codec_context.name,'audioCodec':a.codec_context.name if a else None,'audioSamples':audios,'srtCues':len(lines),'timelineCues':len(tl['cues']),'reviewStatus':ed.get('review_status'),'releaseReady':ed.get('releaseReady',False),'continuousHumanListen':False})
(root/'legacy-media-check.json').write_text(json.dumps({'samples':out,'releaseReady':False},ensure_ascii=False,indent=2),encoding='utf8')
print(json.dumps(out,ensure_ascii=False,indent=2))
