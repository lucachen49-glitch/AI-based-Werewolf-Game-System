"""Local verification only. No live games, publication or cloud synthesis."""
from pathlib import Path as P
import json,os,hashlib,sys,traceback,subprocess,shutil,platform,re
ROOT=P('output/zodiac-review/v2')
CUT=P(os.environ['WOLF_CUT_SCRIPTS']).resolve()
sys.path.insert(0,str(CUT))
def read(p):return json.loads(P(p).read_text(encoding='utf-8-sig'))
def save(p,data):
 p=P(p);p.parent.mkdir(exist_ok=True,parents=True)
 tmp=p.with_suffix('.pending')
 tmp.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')
 tmp.replace(p)
def digest(p):
 h=hashlib.sha256()
 with open(p,'rb') as f:
  for b in iter(lambda:f.read(2**20),b''):h.update(b)
 return h.hexdigest()
def inputs():
 rows=read('output/zodiac-review/final/audit-1226-a/games-audit.json')['summary']
 assert len({x['game'] for x in rows})==len({x['recording'] for x in rows})==6
 for r in rows:
  d=P('output/recordings')/r['recording']
  yield 'N'+str(r['n']),r,d
 for i,uid in enumerate(['b812a253-6ffd-4548-9e60-052ea903f14c','c2edc11e-4cd7-4459-a616-15f0474ac32c','b302c42c-c0c9-4491-86f2-5148dbd70d6c'],1):
  d=P('output/recordings')/uid
  yield 'G'+str(i),dict(recording=uid,filename=next(d.parent.glob('*'+uid+'.mp4')).name),d
def fingerprint():
 checks={}
 for name,row,d in inputs():
  files=[d/'recording.json',d/'transcript.json',d.parent/row['filename']]
  if 'game' in row:files.append(P('logs/agent-games')/(row['game']+'.jsonl'))
  for f in files:checks[str(f)]=digest(f)
  assert read(files[1])['recordingId']==read(files[0])['id']==row['recording']
  if 'game' in row:
   assert read(files[1])['gameId']==row['game'] and checks[str(files[2])]==row['mediaSHA256']
 save(out/'originals.json',checks)
 if (ROOT/'red/originals.json').exists():assert checks==read(ROOT/'red/originals.json'),'原始文件变化'
 return len(checks)
def run(args,label):
 with (out/(label+'.log')).open('w',encoding='utf8') as f:
  print(args,file=f,flush=True)
  code=subprocess.call(args,stdout=f,stderr=subprocess.STDOUT)
 if code:raise RuntimeError(f'{label}.log exit={code}')
 return label+'.log'
def baseline():
 import import_transcript_json as importer,game_numbers as numbers
 diff={}
 for name,r,d in inputs():
  try:
   raw=read(d/'transcript.json')
   result=importer.normalize(raw,d.parent/r['filename'],d/'transcript.json',0)
   diff[name]=len(result['entries'])
  except Exception as e:diff[name]=str(e)
 diff.update(order=numbers.compare('1、2、7号','2、1、7号'),modules=[str(P(x.__file__).resolve()) for x in [numbers,importer]])
 save(out/'raw.json',diff)
 assert all(P(p).parent==CUT for p in diff['modules'])
 assert not diff['order']['matched'] and all(isinstance(diff['N'+str(i)],int) for i in range(1,7)), 'raw.json 原稿故障，规范导入另测'
def control():
 import av,cv2,numpy as np
 frames={}
 for name,r,d in inputs():
  if name in ('G1','G3'):continue
  with av.open(str(d.parent/r['filename'])) as c:
   v=c.streams.video[0]
   for t in ([109.925] if name=='G2' else [360,55.657] if name=='N4' else [360]):
    c.seek(int(t*1e6))
    f=next(f for f in c.decode(v) if f.time>=t)
    img=cv2.resize(f.to_ndarray(format='bgr24'),(405,720))
    tag=f'{name}-{t}';cv2.imencode('.jpg',img)[1].tofile(str(out/(tag+'.jpg')))
    frames[tag]=(f.time,cv2.cvtColor(img,cv2.COLOR_BGR2GRAY)[:88])
 template=next(iter(frames.values()))[1]
 scores={k:dict(pts=t,toolbar=float(cv2.matchTemplate(img,template,cv2.TM_CCOEFF_NORMED)[0,0])) for k,(t,img) in frames.items()}
 save(out/'frames.json',scores)
 assert all((r['toolbar']>.43)==k.startswith('N') for k,r in scores.items()),scores
 return scores
def main():
 global out
 name,scope=sys.argv[1:]
 assert re.fullmatch('[A-Za-z0-9_-]+',name)
 out=ROOT/name;out.mkdir(exist_ok=False,parents=True)
 results=dict(command=sys.argv,python=sys.version,node=subprocess.getoutput('node -v'),head=subprocess.getoutput('git rev-parse HEAD'),skill=str(CUT),free={p:shutil.disk_usage(p).free for p in ['C:/','D:/'] if P(p).exists()},checks={})
 def check(label,fn):
  try:row=dict(status='passed',result=fn())
  except FileNotFoundError as e:row=dict(status='missing',error=str(e))
  except Exception:row=dict(status='failed',error=traceback.format_exc())
  results['checks'][label]=row;save(out/'results.json',results);print(label,row['status'],row.get('error','')[-350:],flush=True)
 check('originals',fingerprint)
 if scope=='baseline':
  check('raw',baseline)
  check('old-entry',lambda:run(['node','scripts/probe-zodiac.cjs',str(out)],'probe'))
 if scope in ('baseline','capture','all'):check('composition',control)
 for stage in 'capture import privacy director audio behavior studio delivery'.split():
  if scope in ('all',stage):check(stage,lambda:run([sys.executable,'-X','utf8','-B','scripts/review-'+stage+'.py',str(out)],stage))
 sys.exit(int(any(r['status']!='passed' for r in results['checks'].values())))
if __name__=='__main__': main()
