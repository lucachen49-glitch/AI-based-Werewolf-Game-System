from pathlib import Path
import sys,subprocess,av,json
out=Path(sys.argv[1])
subprocess.run(['node','scripts/zodiac-studio-check.cjs',str(out)],check=True)
record=json.loads((out/'studio/task.json').read_text(encoding='utf8'))
for file in set(row['render'] for row in record):
 with av.open(file) as c:
  v=c.streams.video[0]
  assert sum(1 for _ in c.decode(v))==v.frames>0
 print(file,'decoded')
