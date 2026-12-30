"""Only user-installed offline speech.cpp. Explicit local production choice, no network."""
import sys,os,json,subprocess,importlib
from pathlib import Path as P
v=importlib.import_module('zodiac-v2')
from game_numbers import number_tokens,compare,spoken_text
out=P(sys.argv[1])
profiles=json.loads(subprocess.check_output(['node','-e',"console.log(JSON.stringify(require('./character-voice-profiles.cjs').ZODIAC_VOICE_PROFILES))"]))
items=[]
for key in ['N4','N2']:
 events=v.read(out/'inputs'/key/'public.json')['events']
 if key=='N4':
  take=[e for e in events if (e['round']==1 and e['kind']=='dialogue' and e['seat'] in [8,11,0,1,2,3]) or (e['round']==2 and e.get('seat')==0) or (e['kind']=='exile' and e['round']==1) or e['kind']=='winner']
  take.sort(key=lambda e:e.get('seat')!=0 or e['round']!=1)
 else:
  take=[e for e in events if e['round']==6 and e['kind'] in ('exile','hunter-result','winner') or e['round']==3 and e.get('stage')=='pk' and e['kind']=='dialogue']
 for e in take:
  person=profiles[e['characterId']] if e.get('characterId') else None
  text=e['text'];line=spoken_text(dict(text=text))
  assert compare(text,line)['matched']
  items.append(dict(id=e['id'],voice=person['voice'] if person else 'Aiden',speaker=e.get('name') or '旁白',text=text,spoken_text=line,character_id=e.get('characterId'),expected_numbers=number_tokens(text),emotion=person['direction'] if person else '自然清晰地播报结算。'))
model=P('D:/狼人杀剪辑/03-上一版与配音资源/上一版与配音资源/speech-runtime')
dest=out/'voice'
v.save(out/'local-inventory.json',dict(items=items))
subprocess.run([sys.executable,'-B',str(v.CUT/'synthesize_qwen.py'),'--inventory',str(out/'local-inventory.json'),'--runtime',str(model/'speech.exe'),'--model',str(model/'qwen3-1.7b-q8.gguf'),'--out',str(dest),'--threads','5'],check=True)
