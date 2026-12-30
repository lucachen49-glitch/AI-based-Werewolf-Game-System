from pathlib import Path
import subprocess,sys
out=Path(sys.argv[1])
subprocess.run(['node','scripts/source-review.cjs',str(out)],check=True)
subprocess.run(['node','--test','stage-e.test.cjs','zodiac-v2.test.cjs'],check=True)
