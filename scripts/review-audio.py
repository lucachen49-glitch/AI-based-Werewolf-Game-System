import re,sys,os,importlib,importlib.util
from collections import Counter
from pathlib import Path as P
v=importlib.import_module('zodiac-v2')
import game_numbers as g
out=P(sys.argv[1])
spec=importlib.util.spec_from_file_location('old',v.ROOT/'start/snapshot/skill/scripts/game_numbers.py')
old=importlib.util.module_from_spec(spec);spec.loader.exec_module(old)
rows=[];missing=[];lines=[]
for name,r,d in v.inputs():
 if not name.startswith('N'):continue
 for e in v.read(d/'transcript.json')['entries']:
  if e['kind']!='dialogue':continue
  t=e['text']
  lines.append(dict(game=name,id=e['id'],speaker=e['name'],characterId=e['characterId'],text=t,spoken_text=g.spoken_text(e),expected=g.number_tokens(t),sourceMs=e['durationMs'],asr=None,review='原片无对白'))
  known={x['_start'] for x in old._token_spans(t)}
  new={x['_start']:x['meaning'] for x in g._token_spans(t)}
  for m in re.finditer('[0-9]+',t):
   if m.start() not in known:
    missing.append(dict(game=name,id=e['id'],index=m.start(),value=m[0],context=t[max(0,m.start()-9):m.end()+9],group=new.get(m.start(),'歧义待核')))
  for m in re.finditer(r'(?<!\d)(?:1[012]|[1-9])(?:、(?:1[012]|[1-9]))+号',t):
   values=m[0][:-1].split('、');expected=list(map(int,values));other=values.copy()
   j=next(i for i,z in enumerate(values) if z!=values[0])
   other[0],other[j]=other[j],other[0]
   replace=lambda a:t[:m.start()]+'、'.join(a)+'号'+t[m.end():]
   actual=[x['value'] for x in g._token_spans(t) if m.start()<=x['_start']<m.end() and x['meaning']=='seat']
   rows.append(dict(game=name,id=e['id'],original=t,group=m[0],expected=expected,actual=actual,
    originalOK=g.compare(t,t)['matched'] and actual==expected,swapBlocked=not g.compare(t,replace(other))['matched'],dropBlocked=not g.compare(t,replace(values[1:]))['matched']))
v.save(out/'numbers.json',rows);v.save(out/'unmatched.json',missing);v.save(out/'voices.json',lines)
print(g.__file__,len(rows),len(lines),len(missing),Counter(x['group'] for x in missing))
print(Counter((x['originalOK'],x['swapBlocked'],x['dropBlocked']) for x in rows))
assert len(rows)==46 and len(lines)==256 and len(missing)==356
assert all(x['originalOK'] and x['swapBlocked'] and x['dropBlocked'] for x in rows)
assert not g.compare('同尺看1、2号','同尺看3、2号')['matched']
assert not g.number_tokens('一心一意，房间编号2026，今天是星期三')
assert all(g.compare(x['text'],x['spoken_text'])['matched'] for x in lines)
import subprocess
subprocess.run(['node','scripts/zodiac-voices.cjs',str(out)],check=True)
