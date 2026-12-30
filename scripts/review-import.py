import sys,os,csv,subprocess
from pathlib import Path as P
from importlib import import_module
v=import_module('zodiac-v2')
sys.path.insert(0,'test-support/wolf-video-cut')
from local_samples import item_for,simple_plan,example_cut
from event_inventory import content_records,validate_ballots,export_sidecars
import import_transcript_json as api,recording_protocol as proto
from creative_package import presentation_plan
out=P(sys.argv[1])
assert all(P(m.__file__).resolve().parent==v.CUT for m in (proto,api))
print(sys.executable,api.__file__,proto.__file__)
subprocess.run(['node','scripts/source-review.cjs',str(out)],check=True)
opening=dict(opening_duration=3,shots=[],fingerprint='3s',bindings={},effects=[],spec={})
report={}
for name,r,d in v.inputs():
 raw=v.read(d/'transcript.json')
 video=d.parent/r['filename']
 folder=out/'inputs'/name
 folder.mkdir(exist_ok=True,parents=True)
 try:original=len(api.normalize(raw,video,d/'transcript.json',0)['entries'])
 except ValueError as exc:original=str(exc)
 src=folder/'transcript.json' if name.startswith('N') else d/'transcript.json'
 t=v.read(src);result=api.normalize(t,video,src,0)
 es=result['entries']
 assert len(es)==len(raw['entries']) and not result['releaseReady']
 items=[]
 for old,e in zip(raw['entries'],es):
  assert all(e['raw'].get(k)==old.get(k) for k in ('id','round','phase','stage','text','seat','target','voter','sequence','startedMs','endedMs')),old['id']
  items.append(item_for(e['raw']))
 if name.startswith('N'):
  assert result['sourceImportable'] and result['needsRebuild'] and not result['materialReady']
  assert all(proto.valid_pages(e['raw']) for e in es)
  assert not validate_ballots(items),validate_ballots(items)
 base=simple_plan(items,items[-1]['output_end']+1)
 for tag,plan,delta in [('base',base,0),('opening',presentation_plan(base,opening),3)]:
  records=content_records(plan)
  assert [x['id'] for x in records]==[e['id'] for e in raw['entries']]
  dest=folder/tag;dest.mkdir(exist_ok=True)
  assert export_sidecars(plan,dest)==len(items)
  with (dest/'dialogue-map.csv').open(encoding='utf-8-sig') as f:disk=list(csv.DictReader(f))
  assert len(disk)==len(items)
  for rec,e in zip(records,es):
   assert all(abs(rec['output_'+a]-e[a]-delta)<=.001 for a in ['start','end'])
 report[name]=dict(id=t['recordingId'],raw=original,normalized=len(es),speeches=sum(x['kind']=='dialogue' for x in es),
  pages=sum(len(x.get('captionPages',[])) for x in es),votes=sum(x.get('eventKind')=='vote-reveal' for x in es),
  summaries=sum(x.get('eventKind')=='vote-summary' for x in es),captions=sum(x['audio_mode']=='caption_only' for x in es),
  source=result.get('sourceImportable'),rebuild=result.get('needsRebuild'),releaseReady=result['releaseReady'],
  migration=len(result['migration']),sha256=result['input_sha256'],differences=[])
 print(name,report[name],flush=True)
 v.save(out/'import.json',report)
def total(prefix,key):return sum(r[key] for name,r in report.items() if name.startswith(prefix))
assert [total('N',k) for k in ('normalized','speeches','pages','votes','summaries')]==[782,256,3092,251,30]
assert [total('G',k) for k in ('normalized','captions')]==[322,117]
cut=example_cut()
assert cut['caption_events'][0]['output_start']==3 and presentation_plan(cut,opening)['caption_events'][0]['output_start']==6
