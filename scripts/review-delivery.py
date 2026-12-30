from pathlib import Path as P
import sys,os,importlib,copy,json,subprocess,csv
v=importlib.import_module('zodiac-v2')
m=importlib.import_module('zodiac-media-check')
out=P(sys.argv[1]);root=P(os.environ.get('ZODIAC_MEDIA_ROOT','D:/狼人杀剪辑/27-星座二轮复测'))
source=v.ROOT/'import1/inputs'
report={}
for edition,key,pov in [('N4-H1','N4','public'),('N2-H1','N2','public'),('N4-S1','N4','public'),('N4-G1','N4','god'),('N2-G1','N2','god'),('N4-F1','N4','public')]:
 try:
  result=m.inspect(root/edition,v.read(source/key/(pov+'.json')))
  report[edition]=dict(status='passed',**result)
 except Exception as e:
  import traceback
  report[edition]=dict(status='failed',error=traceback.format_exc())
 v.save(out/'delivery.json',report);print(edition,report[edition]['status'],report[edition].get('error',''),flush=True)
t=v.read(root/'N4-H1/timeline.json');p=v.read(source/'N4/public.json')
mutations={}
for name,mutate,full in [
 ('missing_ballot',lambda t:t['items'].remove(next(e for e in t['items'] if e['kind']=='vote-reveal')),True),
 ('wrong_ballot',lambda t:next(e for e in t['items'] if e['kind']=='vote-reveal').update(target=11),False),
 ('wrong_clock',lambda t:next(e for e in t['items'] if e['kind']=='vote-reveal').update(sourceStart=0),False)]:
 base=v.read(root/'N4-F1/timeline.json') if full else t
 bad=copy.deepcopy(base);mutate(bad)
 try:m.validate_map(bad,p,full=full);mutations[name]=False
 except (AssertionError,KeyError):mutations[name]=True
# A high-contrast mask across the subtitle must fail the exact caption measure.
import cv2,numpy as np
frame=m.read_image(root/'N4-H1/frames/0000.jpg',0);bad=frame.copy();bad[1498:1772,54:1026]=0
score=m.compare(bad,frame);mutations['occluded_subtitle']=score[0]<.97 or score[1]>=4
for a,b in [('N4-S1','N4-G1'),('N2-H1','N2-G1')]:
 left=v.read(root/a/'timeline.json');right=v.read(root/b/'timeline.json')
 assert [(r['id'],r['text'],r['voter'],r['target']) for r in left['items']]==[(r['id'],r['text'],r['voter'],r['target']) for r in right['items']]
 assert v.read(root/a/'edition.json')['source_version']!=v.read(root/b/'edition.json')['source_version']
# Every retained public row is drawn from the safe replay, which excludes the private hunter cue.
assert all(mutations.values()),mutations
v.save(out/'mutations.json',mutations)
assert all(x['status']=='passed' for x in report.values()),'逐版媒体检查失败'
n4=v.read(root/'N4-H1/timeline.json')['items'];votes=[e for e in n4 if e['kind']=='vote-reveal']
assert len(votes)==12 and sum(e['target'] is None for e in votes)==11
n2=v.read(root/'N2-H1/timeline.json')['items']
summaries=[e for e in n2 if e['kind']=='vote-summary']
assert [e['round'] for e in summaries]==[3,4,5,6]
assert [e['kind'] for e in n2[-3:]]==['exile','hunter-result','winner']
assert not any(e['id']=='3c77e5e1-48f9-46b9-9999-8a846ead0680' for e in n2)
# B timing proof is an actual local export, not only a fixture assertion.
broot=out/'b-example';broot.mkdir(parents=True,exist_ok=True)
subprocess.run([sys.executable,'-X','utf8','-B','test-support/wolf-video-cut/render_timeline.py',str(broot),'short'],check=True)
subprocess.run([sys.executable,'-X','utf8','-B','scripts/review-b-example.py',str(broot/'short')],check=True)
report['B-example']=v.read(broot/'short/negative-tests.json')
v.save(out/'delivery.json',report)
print('six media editions and mutations checked')
