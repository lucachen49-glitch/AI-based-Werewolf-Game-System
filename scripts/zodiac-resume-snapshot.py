from pathlib import Path
import hashlib,json,shutil,subprocess
root=Path('output/zodiac-review/v2/resume-20261228')
root.mkdir(parents=True,exist_ok=False)
files=subprocess.check_output(['git','ls-files','--cached','--others','--exclude-standard'],text=True,encoding='utf8').splitlines()
rows={}
for name in files:
 p=Path(name)
 if not p.is_file() or p.suffix not in ('.js','.cjs','.py','.ps1','.md','.html','.css','.json'):continue
 rows[name]=hashlib.sha256(p.read_bytes()).hexdigest()
 target=root/'snapshot'/name
 target.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,target)
(root/'sha256.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8')
(root/'status.txt').write_bytes(subprocess.check_output(['git','status','--short','--branch']))
print(len(rows))