"""Measure offline preview lines, without using the synthesis prompt as a transcript."""
from pathlib import Path as P
import sys,os,importlib,subprocess,time,wave,numpy as np
v=importlib.import_module('zodiac-v2')
from faster_whisper import WhisperModel
from game_numbers import compare
model=WhisperModel('D:/狼人杀剪辑/03-上一版与配音资源/上一版与配音资源/whisper-small',device='cpu',compute_type='int8',cpu_threads=4,local_files_only=True)
ff=next(P('.video-venv/Lib/site-packages/imageio_ffmpeg/binaries').glob('ffmpeg*.exe'))
for name in sys.argv[1:]:
 path=P(name)
 final=(path/'preview.mp4').is_file()
 lines=v.read(path/('timeline.json' if final else 'local-inventory.json'))['items']
 result=[]
 for item in lines:
  if final and not item.get('audio'):continue
  audio=path/'preview.mp4' if final else path/'voice'/(item['id']+'.wav')
  if not final:
   for _ in range(90):
    if audio.exists():break
    time.sleep(2)
  if not audio.exists():raise FileNotFoundError(audio)
  args=['-ss',str(item['start']),'-t',str(item['end']-item['start'])] if final else []
  data=subprocess.check_output([str(ff),'-v','error',*args,'-i',str(audio),'-ac','1','-ar','16000','-f','s16le','-'])
  x=np.frombuffer(data,dtype='<i2').astype('float32')/32768
  sig=np.where(np.abs(x)>.015)[0]
  spans,_=model.transcribe(x,language='zh',word_timestamps=True,beam_size=3,condition_on_previous_text=False)
  spans=list(spans);words=[(w.word,w.start,w.end) for s in spans for w in s.words]
  heard=''.join(s.text for s in spans)
  row=dict(id=item['id'],text=item['text'],recognized=heard,words=words,sha=v.digest(audio),length=len(x)/16000,onset=sig[0]/16000 if len(sig) else None,tail=(len(x)-sig[-1])/16000 if len(sig) else None,**compare(item['text'],heard))
  result.append(row);v.save(path/'asr.json',result);print(item['id'],row['matched'],heard,flush=True)
